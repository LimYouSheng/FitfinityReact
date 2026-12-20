"""Recording publication rechecks current domain authority after private object verification."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import func, select

from app.api import session_plans, session_reads
from app.api.admin_supervision import require_admin_access
from app.api.exercise_library import evidence
from app.api.package_action_review import digest
from app.api.session_media_schemas import (
    RecordingIntent,
    RecordingMedia,
    RecordingReview,
    RecordingSaved,
)
from app.api.session_mutation_journal import journal, remember_locked
from app.auth.errors import AuthError
from app.authorization import conflict, session_record, unavailable
from app.media_storage import ObjectEvidence
from app.models.communications import Message, MessageReceipt, SessionEvent
from app.models.media import MediaAsset, MediaDeletion
from app.models.people import StaffUser, Trainer
from app.models.session_media import SessionMediaIntent
from app.models.training import ExercisePlanItem


def clock(session):
    # PostgreSQL now() is constant within a transaction. Never carry its
    # value across a commit or the storage verification boundary.
    prior, instant = session.info.get("recording_clock", (None, None))
    if prior is None or prior is not session.get_transaction():
        instant = session.scalar(select(func.now()))
        session.info["recording_clock"] = session.get_transaction(), instant
    return instant


def project(asset, attached_at):
    if asset is None:
        return None
    return RecordingMedia(
        id=asset.id,
        name=asset.original_filename,
        type=asset.content_type,
        size=asset.size_bytes,
        attachedAt=attached_at or asset.created_at,
        expiresAt=asset.expires_at,
    )


def active_asset(session, identity, item_id):
    # The upload key is unique. Lock only the asset on the preserved side.
    assets = session.execute(
        select(MediaAsset, SessionMediaIntent.completed_at)
        .outerjoin(
            SessionMediaIntent,
            (SessionMediaIntent.upload_id == MediaAsset.id)
            & (SessionMediaIntent.state == "completed"),
        )
        .where(
            MediaAsset.session_id == identity,
            MediaAsset.original_session_id == identity,
            MediaAsset.original_plan_item_id == item_id,
            MediaAsset.purpose == "session_video",
            MediaAsset.status == "ready",
        )
        .order_by(MediaAsset.id)
        .with_for_update(of=MediaAsset)
    ).all()
    if len(assets) > 1:
        raise conflict()
    return assets[0] if assets else (None, None)


def inspect(session, principal, identity, item_id, *, write=False):
    """Current scope, active plan ownership and media expiry are part of every review."""
    plan, booking, rows, _ = session_plans.inspect(
        session, principal, identity, write=write, include_items=False
    )
    item = next((row for row in rows if row.id == item_id and row.retired_at is None), None)
    if item is None:
        raise unavailable()
    asset, attached_at = active_asset(session, identity, item_id)
    live = asset if asset and asset.expires_at > clock(session) else None
    expected = digest(
        {
            "plan": plan.expected,
            "item": item_id,
            "asset": [asset.id, asset.version, asset.expires_at, live is not None]
            if asset
            else None,
        }
    )
    return (
        RecordingReview(
            sessionId=identity,
            exerciseId=item_id,
            version=booking.version,
            expected=expected,
            media=project(live, attached_at),
        ),
        booking,
        item,
        asset,
    )


def original(session, principal, key):
    row = session.scalar(
        select(SessionMediaIntent)
        .where(
            SessionMediaIntent.actor_id == principal.user_id, SessionMediaIntent.request_key == key
        )
        .with_for_update()
    )
    if row is None:
        raise unavailable()
    return row


def view(row):
    return RecordingIntent(
        key=row.request_key, state=row.state, uploadUntil=row.upload_until, result=row.result
    )


def reserve(session, principal, key, body, bucket):
    require_admin_access(session, principal, "sessionContent")
    """Reserve only a reviewed writable target; the private original command cannot drift."""
    fingerprint = digest(body.model_dump(mode="json"))
    found = session.scalar(
        select(SessionMediaIntent)
        .where(
            SessionMediaIntent.actor_id == principal.user_id, SessionMediaIntent.request_key == key
        )
        .with_for_update()
    )
    if found:
        if found.request_sha256 != fingerprint:
            raise AuthError("idempotency_conflict", "Check the original recording save.", 409)
        return view(found)
    reviewed, booking, _, previous = inspect(
        session, principal, body.sessionId, body.exerciseId, write=True
    )
    if reviewed.expected != body.expected:
        raise conflict()
    now = clock(session)
    asset_id = None
    if body.upload:
        if not bucket:
            raise AuthError("MEDIA_UNAVAILABLE", "Protected recording storage is unavailable.", 503)
        asset_id = uuid4()
        session.add(
            MediaAsset(
                id=asset_id,
                purpose="session_video",
                status="pending",
                bucket=bucket,
                object_key=f"recordings/{asset_id}",
                original_filename=body.upload.name,
                content_type=body.upload.type,
                size_bytes=body.upload.size,
                content_sha256=body.upload.sha256,
                uploaded_by=principal.user_id,
                client_id=booking.client_id,
                purchase_id=booking.purchase_id,
                session_id=booking.id,
                original_session_id=booking.id,
                original_plan_item_id=body.exerciseId,
                expires_at=now + timedelta(days=7),
            )
        )
        session.flush()
    row = SessionMediaIntent(
        request_key=key,
        request_sha256=fingerprint,
        expected_sha256=body.expected,
        session_id=body.sessionId,
        plan_item_id=body.exerciseId,
        remove_media=body.remove,
        upload_id=asset_id,
        previous_media_id=previous.id if previous else None,
        duration_seconds=body.duration,
        source=body.source,
        caption=body.caption,
        processing_status=body.processingStatus,
        audio_included=body.audioIncluded,
        upload_until=now + timedelta(minutes=5),
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(row)
    session.flush()
    return view(row)


def preparation(session, principal, key):
    row, checked, _, _ = prepared_context(session, principal, key)
    return row, checked


def prepared_context(session, principal, key):
    row = original(session, principal, key)
    if row.state == "completed":
        return row, None, None, None
    if row.state != "pending" or row.upload_until <= clock(session):
        raise AuthError("SAVE_EXPIRED", "The original recording save expired.", 409)
    context = inspect(session, principal, row.session_id, row.plan_item_id, write=True)
    if context[0].expected != row.expected_sha256:
        raise conflict()
    asset = session.get(MediaAsset, row.upload_id, with_for_update=True) if row.upload_id else None
    if asset and (asset.status != "pending" or asset.session_id != row.session_id):
        raise conflict()
    return row, evidence(asset) if asset else None, context, asset


def retire(session, asset, now, reason):
    """Deny new reads immediately, retaining original bytes through the permitted Undo hold."""
    asset.session_id = None
    work = session.scalar(
        select(MediaDeletion).where(MediaDeletion.media_id == asset.id).with_for_update()
    )
    due = min(now + timedelta(hours=24), asset.expires_at)
    original = session.scalar(
        select(SessionMediaIntent).where(SessionMediaIntent.upload_id == asset.id)
    )
    if original:
        due = max(due, original.upload_until)
    if work is None:
        session.add(MediaDeletion(media_id=asset.id, reason=reason, next_attempt_at=due))
    elif work.status != "done":
        work.next_attempt_at = max(work.next_attempt_at, due)


@journal("session.recording")
def commit(session, principal, key, checked):
    require_admin_access(session, principal, "sessionContent")
    """Publish verified bytes and one receipt atomically, after the second authority check."""
    row, current, context, asset = prepared_context(session, principal, key)
    if row.state == "completed":
        return RecordingSaved.model_validate(row.result)
    if current != checked:
        raise conflict()
    reviewed, booking, item, previous = context
    if (previous.id if previous else None) != row.previous_media_id:
        raise conflict()
    now = clock(session)
    remember_locked(session, [booking, item] + [a for a in (previous, asset) if a is not None])
    if previous:
        retire(session, previous, now, "removed" if row.remove_media else "replaced")
    if asset:
        asset.status, asset.expires_at = "ready", now + timedelta(days=7)
    booking.version += 1
    item.version += 1
    session.add(
        SessionEvent(
            session_id=booking.id,
            session_version=reviewed.version,
            kind="session_video_removed" if row.remove_media else "session_video_saved",
            note="Recording removed."
            if row.remove_media
            else "Private recording saved; processing acceptance remains separate.",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    notice = Message(
        kind="session_updated",
        title="Session recording removed" if row.remove_media else "Session recording saved",
        body="The exercise plan remains unchanged.",
        client_id=booking.client_id,
        purchase_id=booking.purchase_id,
        session_id=booking.id,
        trainer_id=booking.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    session.flush()
    trainer_user = select(Trainer.user_id).where(Trainer.id == booking.trainer_id).scalar_subquery()
    recipients = session.scalars(
        select(StaffUser.id).where(
            StaffUser.status == "active",
            (StaffUser.role == "owner")
            | (StaffUser.id == principal.user_id)
            | (StaffUser.id == trainer_user),
        )
    ).all()
    for identity in set(recipients):
        session.add(MessageReceipt(message_id=notice.id, user_id=identity))
    media = (
        RecordingMedia(
            id=asset.id,
            name=asset.original_filename,
            type=asset.content_type,
            size=asset.size_bytes,
            attachedAt=now,
            expiresAt=asset.expires_at,
        )
        if asset
        else None
    )
    result = RecordingSaved(
        sessionId=booking.id, exerciseId=item.id, version=booking.version, savedAt=now, media=media
    )
    row.state, row.completed_at, row.result = "completed", now, result.model_dump(mode="json")
    session.flush()
    return result


@dataclass(frozen=True)
class ReadableRecording:
    asset_id: UUID
    version: int
    deadline: datetime
    checked: ObjectEvidence


def readable(session, principal, identity, item_id) -> ReadableRecording | None:
    # Playback needs the scoped booking, active item and exact asset. It does
    # not issue an edit token. Recheck all three at each lease boundary.
    session_record(session, principal, identity)
    item = session.scalar(
        select(ExercisePlanItem.id)
        .where(
            ExercisePlanItem.id == item_id,
            ExercisePlanItem.session_id == identity,
            ExercisePlanItem.retired_at.is_(None),
        )
        .with_for_update()
    )
    if item is None:
        raise unavailable()
    if session_plans.has_signed_evidence(session, identity):
        session_reads.detail(session, principal, identity)
    asset, _ = active_asset(session, identity, item_id)
    if asset is None or asset.expires_at <= clock(session):
        return None
    return ReadableRecording(asset.id, asset.version, asset.expires_at, evidence(asset))
