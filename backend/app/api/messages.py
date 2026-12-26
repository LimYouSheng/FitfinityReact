"""Recipient-scoped message projections and durable personal read-state commands."""

import hashlib
import json
from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import and_, exists, not_, or_, select, text
from sqlalchemy.orm import aliased

from app.api.directory import bounded
from app.api.message_schemas import (
    DismissalEvidence,
    MessageReadState,
    MessageRequest,
    MessageRequestSlot,
    PersonalMessage,
    RequestResolutionActor,
)
from app.api.renewal_policy import renewal_alternative
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.email_notices import notice_states, projected_kind
from app.models.admin_management import ACTION_GROUPS, AdminApprovalRequirement
from app.models.api import MessageReadReceipt, RenewalDismissal
from app.models.communications import (
    ChangeRequest,
    Message,
    MessageReceipt,
    RequestEvent,
    RequestSlot,
)
from app.models.evidence import RemunerationApproval
from app.models.package_actions import (
    PackageActionReceipt,
    PackageActionRequest,
    PackageDeletionUndo,
)
from app.models.people import StaffUser, Trainer
from app.models.session_mutations import (
    MutationRequest,
    SessionMutationUndo,
)
from app.models.training import PackagePurchase, TrainingSession

# Use the same recipient wording in the projected receipt and paginated search.
SESSION_REASSIGNED = "Session reassigned"
SESSION_ASSIGNED = "Session assigned"
ASSIGNED_TO_YOU = " assigned this session to you."
PACKAGE_ASSIGNED = "Package assigned to you"
PACKAGE_TRAINER = "\nPackage Trainer · "
PACKAGE_ADDED_BY_YOU = "\nYou added this package"
ASSIGNMENT_REMOVED = "Client reassigned"
BOOKINGS_CHANGED = "Schedule updated"
PAY_APPROVED = "Remuneration approved"
RATES_CHANGED = "Session rates updated"
CHECK_RATES = "\nView your profile to check your new rates."
PERMISSIONS_CHANGED = "Permissions updated"
YOUR_PERMISSIONS = "Your permissions have changed.\n"
CLOSED_EMAIL_NOTICES = {
    "trainer_email_completed": (
        "Login email changed",
        "Your new email is now used for sign-in and account recovery.",
    ),
    "trainer_email_cancelled": (
        "Email change cancelled",
        "This request was cancelled. Its code can no longer be used.",
    ),
    "trainer_email_superseded": (
        "Email request replaced",
        "A new request replaced this one. The previous code is no longer valid.",
    ),
}


def scope(principal):
    return recipient_scope(
        principal.user_id,
        principal.role == "admin",
        principal.manages("remuneration"),
        principal.manages("trainerRates"),
        principal.manages("trainerGrants"),
    )


def recipient_scope(user_id, admin, remuneration, rates, grants=False):
    """One policy for personal reads and per-session real-time routing."""
    own = (
        exists()
        .where(MessageReceipt.message_id == Message.id, MessageReceipt.user_id == user_id)
        .correlate_except(MessageReceipt)
    )
    # An old receipt must not reveal plan details after a transfer.
    own = and_(
        own,
        or_(
            Message.kind != "session_plan",
            exists(
                select(TrainingSession.id)
                .join(Trainer, Trainer.id == TrainingSession.trainer_id)
                .where(TrainingSession.id == Message.session_id, Trainer.user_id == user_id)
                .correlate_except(TrainingSession, Trainer)
            ),
        ),
    )
    # A previous cover must not be able to reopen an assignment notice with
    # client details. The package Trainer retains the operational history.
    viewer = aliased(Trainer)
    own = and_(
        own,
        or_(
            Message.kind.not_in(("session_transfer", "session_update")),
            Message.session_id.is_(None),
            ~exists(select(viewer.id).where(viewer.user_id == user_id).correlate_except(viewer)),
            exists(
                select(TrainingSession.id)
                .join(PackagePurchase, PackagePurchase.id == TrainingSession.purchase_id)
                .join(
                    viewer,
                    or_(
                        viewer.id == TrainingSession.trainer_id,
                        viewer.id == PackagePurchase.trainer_id,
                    ),
                )
                .where(TrainingSession.id == Message.session_id, viewer.user_id == user_id)
                .correlate_except(TrainingSession, PackagePurchase, viewer)
            ),
        ),
    )
    if admin is False:
        return own
    # Admins receive permitted Owner notices, including retained notices
    # created before that Admin joined. Their read state is still entirely personal.
    owner = exists(
        select(MessageReceipt.id)
        .join(StaffUser, StaffUser.id == MessageReceipt.user_id)
        .where(MessageReceipt.message_id == Message.id, StaffUser.role == "owner")
    )
    rule = AdminApprovalRequirement
    restrictions = [
        (
            or_(
                Message.kind.in_(("trainer_created", "trainer_profile")),
                and_(
                    Message.kind == "saved_edit",
                    Message.trainer_id.is_not(None),
                    Message.client_id.is_(None),
                    Message.session_id.is_(None),
                ),
            ),
            ACTION_GROUPS[1],
        ),
        (Message.kind == "availability_update", ACTION_GROUPS[2]),
        (Message.kind == "trainer_status", ("trainerLifecycle",)),
        (Message.kind == "exercise_library_update", ("exerciseLibrary",)),
        (Message.kind == "package_setup", ("packageCatalogue",)),
        (Message.kind == "content_update", ("content",)),
    ]
    blocked = (
        exists()
        .where(
            rule.user_id == user_id,
            rule.required,
            or_(*(and_(condition, rule.area.in_(areas)) for condition, areas in restrictions)),
        )
        .correlate_except(rule)
    )
    return and_(
        or_(not_(admin), ~blocked),
        or_(not_(admin), grants, Message.kind != "trainer_permissions"),
        or_(
            own,
            and_(
                admin,
                owner,
                Message.kind.not_in(
                    [
                        "admin_operation_request",
                        "admin_operation_decision",
                        "admin_permissions",
                        "admin_account",
                        "authenticator_reset",
                        "automatic_email_problem",
                        "email_failed",
                        "email_unknown",
                    ]
                ),
            ),
        ),
        or_(
            not_(admin),
            remuneration,
            and_(Message.remuneration_id.is_(None), ~Message.kind.startswith("remuneration")),
        ),
        or_(not_(admin), rates, Message.kind != "trainer_rates"),
    )


def renewed_purchase():
    original = aliased(PackagePurchase)
    return exists(
        select(original.id).where(
            original.id == Message.purchase_id,
            exists(
                select(PackagePurchase.id).where(
                    PackagePurchase.client_id == original.client_id,
                    PackagePurchase.id != original.id,
                    renewal_alternative(),
                )
            ),
        )
    )


def active_renewal_scope():
    """Shared renewal eligibility for Home, message hydration and category filters."""
    return ~renewed_purchase() & ~exists().where(RenewalDismissal.message_id == Message.id)


def read_state(message_id, receipt):
    return MessageReadState(
        id=message_id,
        version=receipt.version if receipt else 0,
        read=bool(receipt and receipt.read_at),
        readAt=receipt.read_at if receipt else None,
    )


def notice_fields(row, receipt, principal):
    """Shared nonfinancial notification fields; callers own associated evidence."""
    return {
        **read_state(row.id, receipt).model_dump(),
        "recipientUserId": principal.user_id,
        "kind": row.kind,
        "title": row.title,
        "body": (
            row.body.partition("\nTrainer · ")[0]
            if row.kind == "renewal" and principal.role == "trainer"
            else row.body
        ),
        "createdAt": row.created_at,
        "actorId": row.actor_id,
        "actorName": row.actor_name,
        "clientId": row.client_id,
        "purchaseId": row.purchase_id,
        "sessionId": row.session_id,
        "trainerId": row.trainer_id,
        "requestId": row.request_id,
        "exerciseId": row.exercise_id,
        "packageId": row.package_template_id,
        "contentId": row.content_id,
    }


def records(session, principal, *, ids=None):
    if ids is not None and not ids:
        return []
    statement = select(Message).where(scope(principal))
    if ids is not None:
        statement = statement.where(Message.id.in_(ids))
    messages = bounded(
        session,
        statement.order_by(Message.created_at.desc(), Message.id),
    )
    if ids is not None:
        positions = {identity: index for index, identity in enumerate(ids)}
        messages.sort(key=lambda row: positions[row.id])
    ids = [row.id for row in messages]
    receipts = {
        row.message_id: row
        for row in session.scalars(
            select(MessageReceipt).where(
                MessageReceipt.message_id.in_(ids), MessageReceipt.user_id == principal.user_id
            )
        )
    }
    return project_inbox(session, principal, messages, receipts)


def request_context(session, messages):
    request_ids = [row.request_id for row in messages if row.request_id]
    if not request_ids:
        return {}, {}
    slots = defaultdict(list)
    for row in bounded(
        session,
        select(RequestSlot)
        .where(RequestSlot.request_id.in_(request_ids))
        .order_by(RequestSlot.side, RequestSlot.weekday, RequestSlot.starts_at),
        28000,
    ):
        slots[row.request_id].append(MessageRequestSlot.model_validate(row))
    resolutions = {
        row.request_id: RequestResolutionActor(id=row.actor_id, name=row.actor_name)
        for row in session.scalars(
            select(RequestEvent).where(
                RequestEvent.request_id.in_(request_ids), RequestEvent.sequence == 2
            )
        )
    }
    reversals = dict(
        session.execute(
            select(PackageActionRequest.request_id, PackageDeletionUndo.created_at)
            .join(
                PackageDeletionUndo, PackageDeletionUndo.action_id == PackageActionRequest.action_id
            )
            .where(PackageActionRequest.request_id.in_(request_ids))
        ).all()
    )
    requests = {}
    for row in session.scalars(select(ChangeRequest).where(ChangeRequest.id.in_(request_ids))):
        fields = {
            name: getattr(row, name)
            for name in MessageRequest.model_fields
            if name not in {"slots", "resolved_by"}
        }
        requests[row.id] = MessageRequest(
            **fields, slots=slots[row.id], resolved_by=resolutions.get(row.id)
        )
    reversals.update(
        dict(
            session.execute(
                select(MutationRequest.entity_id, SessionMutationUndo.created_at)
                .join(
                    SessionMutationUndo,
                    SessionMutationUndo.mutation_id == MutationRequest.mutation_id,
                )
                .where(MutationRequest.entity_id.in_(request_ids), MutationRequest.side == "after")
            ).all()
        )
    )
    return requests, reversals


def renewal_context(session, messages):
    ids = [row.id for row in messages if row.kind == "renewal"]
    if not ids:
        return {}, {}
    states, dismissals = {}, {}
    for key, renewed, dismissal in session.execute(
        select(Message.id, renewed_purchase(), RenewalDismissal)
        .outerjoin_from(Message, RenewalDismissal, RenewalDismissal.message_id == Message.id)
        .where(Message.id.in_(ids))
    ):
        states[key] = "renewed" if renewed else "active"
        if dismissal:
            dismissals[key] = dismissal_evidence(dismissal)
    return states, dismissals


def project_inbox(session, principal, messages, receipts):
    """Hydrate only the references on this already recipient-scoped page."""
    if not messages:
        return []
    ids = [row.id for row in messages]
    requests, reversals = request_context(session, messages)
    remuneration_ids = [row.remuneration_id for row in messages if row.remuneration_id]
    cycles = (
        dict(
            session.execute(
                select(RemunerationApproval.id, RemunerationApproval.cycle_key).where(
                    RemunerationApproval.id.in_(remuneration_ids)
                )
            ).all()
        )
        if remuneration_ids
        else {}
    )
    renewals, dismissals = renewal_context(session, messages)
    actions = (
        {
            row.message_id: row
            for row in session.scalars(
                select(PackageActionReceipt).where(
                    PackageActionReceipt.message_id.in_(ids),
                    PackageActionReceipt.undo_expires_at.is_not(None),
                    ~exists().where(
                        AdminApprovalRequirement.user_id == principal.user_id,
                        AdminApprovalRequirement.area == "clientPackages",
                        AdminApprovalRequirement.required,
                    )
                    if principal.role == "admin"
                    else True,
                )
            )
        }
        if principal.manages_operations
        else {}
    )
    undone = (
        set(
            session.scalars(
                select(PackageDeletionUndo.action_id).where(
                    PackageDeletionUndo.action_id.in_([row.id for row in actions.values()])
                )
            )
        )
        if actions
        else set()
    )
    result = []
    email_states = notice_states(session, principal, messages)
    for row in messages:
        fields = notice_fields(row, receipts.get(row.id), principal)
        if row.kind == "session_update" and fields["body"] == (
            "Undo is available for 24 hours while affected records remain eligible. "
            "Original history is retained."
        ):
            fields["body"] = "The change was saved."
        fields["kind"] = projected_kind(row, email_states)
        if principal.role == "trainer":
            if row.kind == "client_assignment" and row.trainer_id != principal.trainer_id:
                fields.update(
                    title=ASSIGNMENT_REMOVED,
                    body=f"Assignment removed by {row.actor_name}.",
                    trainerId=None,
                    clientId=None,
                    purchaseId=None,
                    sessionId=None,
                )
            elif (
                row.kind == "package_updated"
                and row.trainer_id
                and row.trainer_id != principal.trainer_id
            ):
                fields.update(
                    title=BOOKINGS_CHANGED,
                    body=f"Your bookings changed. Updated by {row.actor_name}.",
                    trainerId=None,
                    clientId=None,
                    purchaseId=None,
                    sessionId=None,
                )
            elif row.kind == "package_added":
                personal = row.body.partition(PACKAGE_TRAINER)[0]
                if row.actor_id == principal.user_id:
                    personal = personal.rsplit("\n", 1)[0] + PACKAGE_ADDED_BY_YOU
                else:
                    fields["title"] = row.title.replace("Package added", PACKAGE_ASSIGNED, 1)
                fields["body"] = personal
            elif row.kind == "session_transfer" and row.trainer_id == principal.trainer_id:
                slot = row.body.partition("\n")[0]
                fields.update(
                    title=row.title.replace(SESSION_REASSIGNED, SESSION_ASSIGNED, 1),
                    body=f"{slot}\n{row.actor_name}{ASSIGNED_TO_YOU}",
                )
            elif row.kind == "remuneration_approval":
                fields["title"] = PAY_APPROVED
            elif row.kind == "trainer_rates":
                fields.update(
                    title=RATES_CHANGED,
                    body=row.body + CHECK_RATES,
                )
            elif row.kind == "trainer_permissions":
                fields.update(
                    title=PERMISSIONS_CHANGED,
                    body=YOUR_PERMISSIONS + row.body,
                )
        if fields["kind"] in CLOSED_EMAIL_NOTICES:
            fields["title"], fields["body"] = CLOSED_EMAIL_NOTICES[fields["kind"]]
        result.append(
            PersonalMessage(
                **fields,
                undo=(
                    {
                        "id": actions[row.id].id,
                        "count": len(actions[row.id].result["deletedSessionIds"]),
                        "notice": "The package will also be reactivated."
                        if actions[row.id].operation == "deactivate"
                        else None,
                        "expiresAt": actions[row.id].undo_expires_at,
                        "status": "undone"
                        if actions[row.id].id in undone
                        else "expired"
                        if actions[row.id].undo_expires_at <= datetime.now(UTC)
                        else "available",
                    }
                    if row.id in actions
                    else None
                ),
                remunerationCycle=cycles.get(row.remuneration_id),
                request=requests.get(row.request_id),
                reversedAt=reversals.get(row.request_id),
                renewalStatus="removed" if row.id in dismissals else renewals.get(row.id),
                renewalDismissal=dismissals.get(row.id),
            )
        )
    return result


def command_lock(session):
    session.execute(text("SELECT pg_advisory_xact_lock(714602041)"))


def visible_message(session, principal, identity):
    message = session.scalar(select(Message).where(Message.id == identity, scope(principal)))
    if message is None:
        raise unavailable()
    return message


def receipt(session, principal, key):
    command_lock(session)
    return session.scalar(
        select(MessageReadReceipt).where(
            MessageReadReceipt.actor_id == principal.user_id, MessageReadReceipt.request_key == key
        )
    )


def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    visible_message(session, principal, saved.message_id)
    return MessageReadState.model_validate(saved.result)


def save(session, principal, message_id, key, body):
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(message_id), **body.model_dump(mode="json")},
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()
    visible_message(session, principal, message_id)
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return MessageReadState.model_validate(saved.result)
    current = session.scalar(
        select(MessageReceipt)
        .where(MessageReceipt.message_id == message_id, MessageReceipt.user_id == principal.user_id)
        .with_for_update()
    )
    if (current.version if current else 0) != body.expectedVersion:
        raise conflict()
    if current is None:
        current = MessageReceipt(message_id=message_id, user_id=principal.user_id)
        session.add(current)
    else:
        current.version += 1
    current.read_at = (current.read_at or datetime.now(UTC)) if body.read else None
    session.flush()
    result = read_state(message_id, current)
    session.add(
        MessageReadReceipt(
            request_key=key,
            request_sha256=digest,
            message_id=message_id,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def dismissal_evidence(row):
    return DismissalEvidence(at=row.created_at, by={"id": row.actor_id, "name": row.actor_name})
