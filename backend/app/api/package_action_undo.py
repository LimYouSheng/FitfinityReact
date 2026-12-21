"""Restore only an unchanged, unexpired deletion; preserve increasing booking versions."""

from dataclasses import dataclass
from datetime import datetime
from types import SimpleNamespace
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import func, insert, literal, select

from app.api import package_action_review as reviews
from app.api.admin_supervision import require_admin_access
from app.api.exercise_library import evidence
from app.api.package_action_save import ARCHIVED_FIELDS, locked_deletions
from app.api.package_action_schemas import PackageUndoReview, PackageUndoState
from app.api.package_notice import package_notice
from app.api.session_booking_review import position
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.communications import ChangeRequest, MessageReceipt, SessionEvent
from app.models.media import MediaAsset
from app.models.package_actions import (
    PackageActionReceipt,
    PackageActionRequest,
    PackageArchivedMedia,
    PackageDeletionUndo,
    SessionArchive,
)
from app.models.training import PackagePurchase, TrainingSession
from app.session_numbering import renumber_locked


@dataclass(frozen=True)
class Inspection:
    view: PackageUndoReview
    action: PackageActionReceipt
    purchase: PackagePurchase
    archives: list[SessionArchive]
    media: list[MediaAsset]
    jobs: dict
    live: list[TrainingSession]


def inspect(session, principal, identity):
    """A review covers every restored row and media lease before external verification."""
    principal.operations()
    require_admin_access(session, principal, "clientPackages")
    action = session.get(PackageActionReceipt, identity)
    if (
        action is None
        or action.operation not in {"deactivate", "delete_sessions"}
        or action.undo_expires_at is None
    ):
        raise unavailable()
    client, purchase, live = reviews.target(session, action.client_id, action.purchase_id)
    now = reviews.clock()
    if (
        action.undo_expires_at <= now
        or purchase.status != "inactive"
        or purchase.version != action.result["purchaseVersion"]
        or client.version != action.client_version
    ):
        raise conflict()
    # Read after the aggregate locks. All three action-level guards are
    # uncorrelated EXISTS probes, independent of the number of bookings.
    undone = (
        select(PackageDeletionUndo.id).where(PackageDeletionUndo.action_id == identity).exists()
    )
    changed = (
        select(PackageActionRequest.id)
        .join(ChangeRequest, PackageActionRequest.request_id == ChangeRequest.id)
        .where(
            PackageActionRequest.action_id == identity,
            (ChangeRequest.status != "rejected")
            | (ChangeRequest.version != PackageActionRequest.resolved_version),
        )
        .exists()
    )
    pending = (
        select(ChangeRequest.id)
        .where(
            ChangeRequest.client_id == client.id,
            ChangeRequest.kind == "fixed_weekly_schedule",
            ChangeRequest.status == "pending",
        )
        .exists()
    )
    linked_media = (
        select(PackageArchivedMedia.archive_id)
        .where(PackageArchivedMedia.archive_id == SessionArchive.id)
        .exists()
    )
    rows = session.execute(
        select(
            SessionArchive,
            TrainingSession.id,
            func.ff_session_contents(SessionArchive.session_id),
            linked_media,
        )
        .outerjoin(TrainingSession, TrainingSession.id == SessionArchive.session_id)
        .where(SessionArchive.action_id == identity, ~undone, ~changed, ~pending)
        .order_by(SessionArchive.session_id)
    ).all()
    local = now.astimezone(ZoneInfo("Asia/Singapore")).replace(tzinfo=None)
    if not rows or len(live) + len(rows) > purchase.total_sessions:
        raise conflict()
    archives = []
    for row, existing, contents, _ in rows:
        if (
            existing is not None
            or contents != row.contents_sha256
            or (
                row.schedule_state == "booked"
                and datetime.combine(row.training_date, row.starts_at) <= local
            )
        ):
            raise conflict()
        archives.append(row)
    # Each immutable link references a required asset. Lock in ID order before
    # reading cleanup work, which can change independently of the purchase.
    assets = (
        session.execute(
            select(MediaAsset, PackageArchivedMedia.original_version)
            .join(PackageArchivedMedia, PackageArchivedMedia.media_id == MediaAsset.id)
            .join(SessionArchive, SessionArchive.id == PackageArchivedMedia.archive_id)
            .where(SessionArchive.action_id == identity)
            .order_by(MediaAsset.id)
            .with_for_update(of=MediaAsset)
        ).all()
        if any(linked for _, _, _, linked in rows)
        else []
    )
    media = []
    for row, original in assets:
        if (
            row.status != "ready"
            or row.session_id is not None
            or row.expires_at <= now
            or row.version != original + 1
        ):
            raise conflict()
        media.append(row)
    jobs = locked_deletions(session, [asset.id for asset in media])
    if any(work.status != "pending" or work.lease_until is not None for work in jobs.values()):
        raise conflict()
    expected = reviews.digest(
        {
            "action": identity,
            "client": client.version,
            "purchase": purchase.version,
            "archives": [row.id for row in archives],
            "live": [[row.id, row.version] for row in live],
            "media": [[row.id, row.version, row.expires_at] for row in media],
        }
    )
    positions = [
        position(
            SimpleNamespace(
                id=row.session_id,
                version=row.original_version,
                **{field: getattr(row, field) for field in ARCHIVED_FIELDS},
            )
        )
        for row in archives
    ]
    view = PackageUndoReview(
        id=identity,
        messageId=action.message_id,
        clientId=client.id,
        purchaseId=purchase.id,
        expected=expected,
        expiresAt=action.undo_expires_at,
        sessions=positions,
    )
    return Inspection(view, action, purchase, archives, media, jobs, live)


def receipt(session, principal, key):
    return session.scalar(
        select(PackageDeletionUndo).where(
            PackageDeletionUndo.actor_id == principal.user_id,
            PackageDeletionUndo.request_key == key,
        )
    )


def reconcile(session, principal, key):
    principal.operations()
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return PackageUndoState.model_validate(saved.result)


def replay(saved, identity, body):
    if saved.request_sha256 != reviews.digest({"id": identity, **body.model_dump()}):
        raise AuthError("idempotency_conflict", "Review the original Undo.", 409)
    return PackageUndoState.model_validate(saved.result)


def commit(session, principal, identity, key, body, checked, *, inspected=None):
    """Reuse the route's locked review only when no external check intervened."""
    principal.operations()
    if inspected is None:
        saved = receipt(session, principal, key)
        if saved:
            return replay(saved, identity, body)
        inspected = inspect(session, principal, identity)
    view, action, purchase = inspected.view, inspected.action, inspected.purchase
    media, archives = inspected.media, inspected.archives
    digest = reviews.digest({"id": identity, **body.model_dump()})
    if view.expected != body.expected or [evidence(row) for row in media] != checked:
        raise conflict()
    now = reviews.clock()
    reactivate = action.operation == "deactivate"
    recipients = (
        select(MessageReceipt.user_id)
        .where(MessageReceipt.message_id == action.message_id)
        .union(select(literal(principal.user_id)))
    )
    notice_id = package_notice(
        session,
        recipients,
        event="schedule",
        kind="package_updated",
        title="Package session deletion undone",
        body=("Package reactivated." if reactivate else "Package remains inactive.")
        + f"\nRestored by {principal.name} · {len(archives)} upcoming "
        + f"session{'s' if len(archives) != 1 else ''}."
        + f"\nCredits unchanged · Valid until {purchase.end_date:%d/%m/%Y}",
        client_id=action.client_id,
        trainer_id=purchase.trainer_id,
        purchase_id=purchase.id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    result = PackageUndoState(id=uuid4(), undoneAt=now)
    session.add(
        PackageDeletionUndo(
            id=result.id,
            action_id=identity,
            request_key=key,
            request_sha256=digest,
            message_id=notice_id,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    session.flush()
    originals = [
        dict(
            id=archive.session_id,
            version=archive.original_version + 1,
            created_at=archive.original_created_at,
            **{field: getattr(archive, field) for field in ARCHIVED_FIELDS},
        )
        for archive in archives
    ]
    # Use Core for the INSERT. ORM bulk creation initializes version to 1,
    # but the archive guard requires exactly the prior version plus one.
    table = TrainingSession.__table__
    restore = insert(table).returning(*table.c)
    restored = session.scalars(select(TrainingSession).from_statement(restore), originals).all()
    for archive in archives:
        session.add(
            SessionEvent(
                session_id=archive.session_id,
                session_version=archive.original_version + 1,
                kind="package_deletion_undone",
                note="Original future booking restored from retained archive.",
                actor_id=principal.user_id,
                actor_name=principal.name,
            )
        )
    for asset in media:
        asset.session_id = asset.original_session_id
        asset.version += 1
        work = inspected.jobs.get(asset.id)
        if work:
            work.next_attempt_at = asset.expires_at
            work.version += 1
    if reactivate:
        # Revalidate every original slot under the same locks as a normal reactivation.
        # A conflict rolls back this entire transaction, including the archive inserts.
        from app.api.client_reactivation import prepare
        from app.models.people import LifecycleEvent

        session.flush()
        review, client, _, _ = prepare(
            session, principal, action.client_id, None, write=True, package_id=purchase.id
        )
        if review.packageError or any(row.error for row in review.rows):
            raise conflict()
        effect = LifecycleEvent(
            purchase_id=purchase.id,
            status="active",
            reason="owner",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(effect)
        session.flush()
        purchase.status, purchase.lifecycle_event_id = "active", effect.id
        client.version += 1
    purchase.version += 1
    session.flush()
    renumber_locked(session, [*inspected.live, *restored])
    return result
