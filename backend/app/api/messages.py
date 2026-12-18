"""Recipient-scoped message projections and durable personal read-state commands."""

import hashlib
import json
from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import and_, exists, func, not_, or_, select, text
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
from app.api.session_mutation_journal import FIELDS
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.email_notices import notice_states, projected_kind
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
from app.models.people import StaffUser
from app.models.session_mutations import (
    MutationRequest,
    MutationSession,
    SessionMutation,
    SessionMutationUndo,
)
from app.models.training import PackagePurchase, TrainingSession


def scope(principal):
    return recipient_scope(
        principal.user_id,
        principal.role == "admin",
        principal.manages("remuneration"),
        principal.manages("trainerRates"),
    )


def recipient_scope(user_id, admin, remuneration, rates):
    """One policy for personal reads and per-session real-time routing."""
    own = (
        exists()
        .where(MessageReceipt.message_id == Message.id, MessageReceipt.user_id == user_id)
        .correlate_except(MessageReceipt)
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
    return and_(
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


def mutation_projections(session, principal, message_ids):
    """Only operations or the original Trainer receive a permitted-change Undo entry."""
    rows = session.scalars(
        select(SessionMutation).where(
            SessionMutation.message_id.in_(message_ids),
            SessionMutation.operation.not_in(("session.plan", "session.copy_plan")),
        )
    ).all()
    mutations = {
        row.id: row
        for row in rows
        if principal.manages_operations
        or (row.actor_id == principal.user_id and row.actor_role == "trainer")
    }
    if not mutations:
        return {}
    undone = dict(
        session.execute(
            select(SessionMutationUndo.mutation_id, SessionMutationUndo.created_at).where(
                SessionMutationUndo.mutation_id.in_(mutations)
            )
        ).all()
    )
    # Match the post-change session state in one query for the entire inbox page.
    # Version alone would incorrectly hide Undo after a later change is reversed.
    changed = or_(
        TrainingSession.id.is_(None),
        *(
            getattr(TrainingSession, field).is_distinct_from(getattr(MutationSession, field))
            for field in FIELDS[TrainingSession]
            if field != "version"
        ),
    )
    summaries = {
        identity: (count, stale)
        for identity, count, stale in session.execute(
            select(MutationSession.mutation_id, func.count(), func.bool_or(changed))
            .outerjoin(TrainingSession, TrainingSession.id == MutationSession.entity_id)
            .where(MutationSession.mutation_id.in_(mutations), MutationSession.side == "after")
            .group_by(MutationSession.mutation_id)
        )
    }
    now = session.scalar(select(func.clock_timestamp()))
    result = {}
    for row in mutations.values():
        count, stale = summaries.get(row.id, (0, False))
        if stale and row.id not in undone and row.expires_at > now:
            continue
        result[row.message_id] = {
            "id": row.id,
            "kind": "session_change",
            "count": count,
            "expiresAt": row.expires_at,
            "status": "undone"
            if row.id in undone
            else "expired"
            if row.expires_at <= now
            else "available",
            "notice": "Undo corrects this record; it cannot recall a shared message."
            if row.operation == "session.handoff"
            else None,
        }
    return result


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
    mutations = mutation_projections(session, principal, ids)
    result = []
    email_states = notice_states(session, principal, messages)
    for row in messages:
        fields = notice_fields(row, receipts.get(row.id), principal)
        fields["kind"] = projected_kind(row, email_states)
        if principal.role == "trainer":
            if row.kind == "session_transfer":
                slot = row.body.partition("\n")[0]
                fields.update(
                    title=row.title.replace("Session reassigned", "Session assigned", 1),
                    body=f"{slot}\n{row.actor_name} assigned this session to you.",
                )
            elif row.kind == "remuneration_approval":
                fields["title"] = "Remuneration approved"
            elif row.kind == "trainer_rates":
                fields.update(
                    title="Session rates updated",
                    body=f"Updated by {row.actor_name}\nView your profile to check your new rates.",
                )
            elif row.kind == "trainer_permissions":
                fields.update(
                    title="Permissions updated",
                    body=f"Your permissions have changed.\nUpdated by {row.actor_name}",
                )
        if fields["kind"] == "trainer_email_completed":
            fields.update(
                title="Login email changed",
                body="Your new email is now used for sign-in and account recovery.",
            )
        elif fields["kind"] == "trainer_email_cancelled":
            fields.update(
                title="Email change cancelled",
                body="This request was cancelled. Its code can no longer be used.",
            )
        elif fields["kind"] == "trainer_email_superseded":
            fields.update(
                title="Email request replaced",
                body="A new request replaced this one. The previous code is no longer valid.",
            )
        result.append(
            PersonalMessage(
                **fields,
                undo=(
                    {
                        "id": actions[row.id].id,
                        "count": len(actions[row.id].result["deletedSessionIds"]),
                        "expiresAt": actions[row.id].undo_expires_at,
                        "status": "undone"
                        if actions[row.id].id in undone
                        else "expired"
                        if actions[row.id].undo_expires_at <= datetime.now(UTC)
                        else "available",
                    }
                    if row.id in actions
                    else mutations.get(row.id)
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
