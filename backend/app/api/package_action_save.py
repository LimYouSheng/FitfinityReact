"""Package status/deletion, retained archives, request decisions and receipts commit together."""

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import ARRAY, Integer, Uuid, bindparam, column, delete, func, select

from app.api import package_action_review as reviews
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.package_action_schemas import PackageActionState, SavePackageAction
from app.api.package_notice import package_notice
from app.api.request_cancellation import DECISION_LOCK
from app.api.request_resolution import notify_all
from app.api.transaction_locks import transaction_lock
from app.auth.errors import AuthError
from app.authorization import conflict, require_package_management, unavailable
from app.models.communications import RequestEvent, SessionEvent
from app.models.media import MediaAsset, MediaDeletion
from app.models.package_actions import (
    PackageActionReceipt,
    PackageActionRequest,
    PackageArchivedMedia,
    SessionArchive,
)
from app.models.people import LifecycleEvent, StaffUser, Trainer
from app.models.training import TrainingSession
from app.session_numbering import renumber_locked

ARCHIVED_FIELDS = (
    "client_id",
    "purchase_id",
    "trainer_id",
    "schedule_slot_id",
    "schedule_state",
    "session_number",
    "training_date",
    "starts_at",
    "ends_at",
    "status",
    "trainer_comments",
    "client_summary",
    "copied_from_session_id",
    "whatsapp_opened_at",
    "whatsapp_open_count",
)


def receipt(session, principal, key):
    transaction_lock(session, DECISION_LOCK)
    return session.scalar(
        select(PackageActionReceipt).where(
            PackageActionReceipt.actor_id == principal.user_id,
            PackageActionReceipt.request_key == key,
        )
    )


@supervised_recovery("purchase.action")
def reconcile(session, principal, key):
    require_package_management(session, principal)
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return PackageActionState.model_validate(saved.result)


def notify(session, principal, client, purchase, rows, operation, count, undo_until):
    """Only active recipients receive the durable internal notice; no provider delivery."""
    trainers = {purchase.trainer_id, *(row.trainer_id for row in rows)}
    users = select(Trainer.user_id).where(Trainer.id.in_(trainers))
    recipients = select(StaffUser.id).where(
        StaffUser.status == "active",
        (StaffUser.role == "owner") | (StaffUser.id == principal.user_id) | StaffUser.id.in_(users),
    )
    title = "Package deactivated" if operation == "deactivate" else "Package sessions deleted"
    return package_notice(
        session,
        recipients,
        event="package_closed" if operation == "deactivate" else "schedule",
        kind="package_updated",
        title=f"{title} · {client.name}",
        body=f"{count} upcoming session{'s' if count != 1 else ''} deleted.\n"
        f"Credits and expiry remain unchanged. Valid until {purchase.end_date:%d/%m/%Y}.\n"
        + (
            f"Deactivated by {principal.name}"
            if operation == "deactivate"
            else f"Deleted by {principal.name}"
        )
        + (
            "\nUndo restores the package and all deleted sessions together within 24 hours."
            if undo_until and operation == "deactivate"
            else "\nUndo is available in Messages for 24 hours."
            if undo_until
            else ""
        ),
        client_id=client.id,
        purchase_id=purchase.id,
        trainer_id=purchase.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )


def reject_requests(session, principal, requests, removed, now, action_id):
    rejected = [row for row in requests if row.session_id in removed]
    for request in rejected:
        request.status, request.resolved_by, request.resolved_at = (
            "rejected",
            principal.user_id,
            now,
        )
        request.version += 1
        request.resolution_note = "Session deleted from inactive package."
        session.add(
            RequestEvent(
                request_id=request.id,
                sequence=2,
                status="rejected",
                note=request.resolution_note,
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
    notify_all(session, principal, rejected)
    for request in rejected:
        session.add(
            PackageActionRequest(
                action_id=action_id, request_id=request.id, resolved_version=request.version
            )
        )
    session.flush()


def locked_deletions(session, media_ids):
    if not media_ids:
        return {}
    work = session.scalars(
        select(MediaDeletion)
        .where(MediaDeletion.media_id.in_(media_ids))
        .order_by(MediaDeletion.media_id)
        .with_for_update()
    )
    return {row.media_id: row for row in work}


def delete_archived(session, rows):
    """Delete only the exact locked versions. Any missing row rolls back the entire action."""
    expected = {row.id: row.version for row in rows}
    locked = (
        func.unnest(
            bindparam("ids", list(expected), type_=ARRAY(Uuid)),
            bindparam("versions", list(expected.values()), type_=ARRAY(Integer)),
        )
        .table_valued(column("id", Uuid), column("version", Integer))
        .render_derived()
    )
    command = (
        delete(TrainingSession)
        .where(TrainingSession.id == locked.c.id, TrainingSession.version == locked.c.version)
        .returning(TrainingSession.id)
        .execution_options(synchronize_session="fetch")
    )
    if set(session.scalars(command)) != expected.keys():
        raise conflict()


def detach_media(session, archives, now, undo_until):
    """Capture all original links before detaching any asset or moving its deadline."""
    if not archives:
        return
    assets = session.scalars(
        select(MediaAsset)
        .where(MediaAsset.session_id.in_(archives))
        .order_by(MediaAsset.id)
        .with_for_update()
    ).all()
    for asset in assets:
        if asset.status == "ready":
            session.add(
                PackageArchivedMedia(
                    archive_id=archives[asset.session_id].id,
                    media_id=asset.id,
                    original_version=asset.version,
                )
            )
    session.flush()
    jobs = locked_deletions(session, [asset.id for asset in assets if asset.status != "deleted"])
    for asset in assets:
        asset.session_id = None
        if asset.status == "deleted":
            asset.version += 1
            continue
        if not undo_until:
            asset.status = "delete_pending"
        asset.version += 1
        work = jobs.get(asset.id)
        due = min(undo_until, asset.expires_at) if undo_until else now
        if work is None:
            session.add(
                MediaDeletion(media_id=asset.id, reason="session_deleted", next_attempt_at=due)
            )
        elif work.status != "done":
            work.next_attempt_at = max(work.next_attempt_at, due)
            work.version += 1
    session.flush()


@supervised(
    "clientPackages",
    "purchase.action",
    SavePackageAction,
    receipt=receipt,
    target=("client_id", "purchase_id"),
)
def save(session, principal, client_id, purchase_id, key, body):
    """The original key recovers one immutable result; changed intent never reuses it."""
    require_package_management(session, principal)
    saved = receipt(session, principal, key)
    digest = reviews.digest(
        {"clientId": client_id, "purchaseId": purchase_id, **body.model_dump(mode="json")}
    )
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError(
                "idempotency_conflict", "Review the original package action before retrying.", 409
            )
        return PackageActionState.model_validate(saved.result)
    client, purchase, bookings = reviews.authorized_target(
        session, principal, client_id, purchase_id
    )
    view, _, _, eligible, requests = reviews.review_locked(
        session, client, purchase, bookings, body.operation
    )
    if view.expected != body.expected:
        raise conflict()
    if body.operation == "delete_sessions" and body.deleteUpcomingSessions:
        raise AuthError("INVALID_REQUEST", "Review one package action.", 422)
    deactivating = body.operation == "deactivate" and purchase.status != "inactive"
    rows = (
        eligible
        if body.operation == "delete_sessions" or (deactivating and body.deleteUpcomingSessions)
        else []
    )
    now, action_id = reviews.clock(), uuid4()
    until = now + timedelta(hours=24) if rows else None
    if deactivating:
        event = LifecycleEvent(
            purchase_id=purchase.id,
            status="inactive",
            reason="owner",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(event)
        session.flush()
        purchase.status, purchase.lifecycle_event_id = "inactive", event.id
    if deactivating or rows:
        purchase.version += 1
        session.flush()
    message_id = (
        notify(session, principal, client, purchase, rows, body.operation, len(rows), until)
        if deactivating or rows
        else None
    )
    result = PackageActionState(
        id=action_id,
        clientId=client.id,
        purchaseId=purchase.id,
        purchaseVersion=purchase.version,
        status=purchase.status,
        deletedSessionIds=[row.id for row in rows],
        messageId=message_id,
        undoUntil=until,
    )
    action = PackageActionReceipt(
        id=action_id,
        request_key=key,
        request_sha256=digest,
        operation=body.operation,
        client_id=client.id,
        purchase_id=purchase.id,
        client_version=view.clientVersion,
        purchase_version=view.purchaseVersion,
        message_id=message_id,
        undo_expires_at=until,
        result=result.model_dump(mode="json"),
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(action)
    session.flush()
    archives = {
        row.id: SessionArchive(
            action_id=action.id,
            session_id=row.id,
            original_version=row.version,
            original_created_at=row.created_at,
            original_updated_at=row.updated_at,
            **{field: getattr(row, field) for field in ARCHIVED_FIELDS},
        )
        for row in rows
    }
    session.add_all(archives.values())
    session.flush()
    reject_requests(session, principal, requests, archives, now, action.id)
    detach_media(session, archives, now, until)
    for row in rows:
        session.add(
            SessionEvent(
                session_id=row.id,
                session_version=row.version,
                kind="package_session_deleted",
                note="Retained package deletion archive.",
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
    session.flush()
    if rows:
        delete_archived(session, rows)
        renumber_locked(session, [row for row in bookings if row.id not in archives])
    return result
