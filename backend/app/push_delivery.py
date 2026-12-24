"""Capture only already-bound devices, reauthorize after commit and consume once."""

import json
import logging
import time
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from sqlalchemy import and_, delete, func, literal_column, select

from app.alerts import ATTENDANCE, EVENTS, TRANSFER_OVERSIGHT
from app.auth.security import TokenVault
from app.models.admin_requests import AdminOperationRequest
from app.models.authentication import AuthAccount, AuthSession
from app.models.communications import ChangeRequest, Message
from app.models.people import StaffIdentity, StaffUser, Trainer
from app.models.push import PushDevice, PushPolicy
from app.models.training import PackagePurchase, TrainingSession
from app.web_push import WebPush

log = logging.getLogger(__name__)


def configured(settings):
    if settings.web_push_key and settings.auth_enabled:
        try:
            return WebPush(settings.web_push_key.get_secret_value(), settings.web_push_contact)
        except ValueError:
            log.warning("Web Push configuration unavailable")
    return None


def policy(session):
    """Every policy update changes xmin, including disabling then restoring the same flags."""
    return session.execute(
        select(literal_column("xmin::text"), PushPolicy.events).where(PushPolicy.enabled)
    ).first()


def enabled(events, event, role):
    flags = events.get(event) if isinstance(events, dict) else None
    return role in EVENTS[event][0] and isinstance(flags, dict) and flags.get(role) is True


def live_session(hours, staff):
    return and_(
        staff.status == "active",
        StaffIdentity.status == "active",
        (staff.role != "trainer") | (Trainer.status == "active"),
        AuthSession.closed_at.is_(None),
        AuthAccount.pending_id.is_(None),
        AuthSession.epoch == AuthAccount.epoch,
        AuthSession.expires_at > func.now(),
        AuthSession.authenticated_at + timedelta(hours=hours) > func.now(),
    )


def devices(hours):
    return (
        select(PushDevice, StaffUser, Trainer.id)
        .join_from(PushDevice, AuthSession, AuthSession.id == PushDevice.session_id)
        .join(StaffIdentity, StaffIdentity.id == AuthSession.identity_id)
        .join(StaffUser, StaffUser.id == AuthSession.user_id)
        .join(AuthAccount, AuthAccount.user_id == StaffUser.id)
        .outerjoin(Trainer, Trainer.user_id == StaffUser.id)
        .where(live_session(hours, StaffUser))
    )


def audience(session, notice, event, proposal, user, trainer):
    if notice.actor_id == user.id and event not in {"email_failed", "email_unknown"}:
        return None
    # The same permission receipt has two different lock-screen audiences.
    if event == "permissions" and notice.kind == "trainer_permissions" and not trainer:
        return None
    if proposal:
        request = session.get(AdminOperationRequest, proposal)
        if not request or request.status != ("pending" if event == "review_admin" else event):
            return None
        if event != "review_admin" and user.id != request.actor_id:
            return None
    if notice.request_id:
        request = session.get(ChangeRequest, notice.request_id)
        if not request or request.status != ("pending" if event == "review_trainer" else event):
            return None
        if event != "review_trainer" and trainer != request.trainer_id:
            if event == "approved" and trainer == request.replacement_trainer_id:
                return "assigned"
            return None
    if event == "renewal":
        from app.api.messages import active_renewal_scope

        if not session.scalar(
            select(Message.id).where(Message.id == notice.id, active_renewal_scope())
        ):
            return None
        if trainer and session.get(PackagePurchase, notice.purchase_id).trainer_id != trainer:
            return None
    if trainer and event == "package" and notice.purchase_id:
        purchase = session.get(PackagePurchase, notice.purchase_id)
        if not purchase or purchase.trainer_id != trainer:
            return None
    if trainer and event == "client" and trainer != notice.trainer_id:
        return "unassigned"
    if (
        trainer
        and event in {"rates", "permissions", "pay", "package"}
        and trainer != notice.trainer_id
    ):
        return None
    # Attendance receipts also belong to the performing Trainer. Only the
    # separate, current package Trainer qualifies for the Trainer push.
    if user.role == "trainer" and event in ATTENDANCE:
        if not trainer or not notice.trainer_id:
            return None
        purchase = session.get(PackagePurchase, notice.purchase_id) if notice.purchase_id else None
        if not purchase or purchase.trainer_id != trainer or trainer == notice.trainer_id:
            return None
    if trainer and event in {"assigned", "schedule"} and notice.session_id:
        booking = session.get(TrainingSession, notice.session_id)
        if not booking or (event == "assigned" and booking.trainer_id != notice.trainer_id):
            return None
        if booking.trainer_id != trainer:
            purchase = session.get(PackagePurchase, booking.purchase_id)
            if (
                event != "assigned"
                or notice.kind != "session_transfer"
                or not purchase
                or purchase.trainer_id != trainer
            ):
                return None
    return event


@dataclass(frozen=True)
class Target:
    binding: UUID
    user: UUID
    role: str
    message: UUID
    event: str
    generation: str
    oversight: bool = False


def targets(session, alerts, hours, binding=None):
    current = policy(session)
    if not current:
        return
    generation, flags = current
    query = devices(hours)
    if binding:
        query = query.where(PushDevice.binding == binding)
    rows = session.execute(query).all()
    for identity, event, proposal in alerts:
        notice = session.get(Message, identity)
        if not notice:
            continue
        from app.api.messages import recipient_scope

        allowed = {}
        for device, user, trainer in rows:
            if user.role not in EVENTS[event][0]:
                continue
            if user.id not in allowed:
                allowed[user.id] = session.scalar(
                    select(Message.id).where(
                        Message.id == identity,
                        recipient_scope(
                            user.id,
                            user.role == "admin",
                            user.manage_remuneration,
                            user.manage_trainer_rates,
                            user.manage_trainer_grants,
                        ),
                    )
                )
            if not allowed[user.id]:
                continue
            selected = audience(session, notice, event, proposal, user, trainer)
            if selected and enabled(flags, selected, user.role):
                yield (
                    Target(
                        device.binding,
                        user.id,
                        user.role,
                        identity,
                        selected,
                        generation,
                        selected == "assigned"
                        and notice.kind == "session_transfer"
                        and trainer != notice.trainer_id,
                    ),
                    device,
                )


def capture(session, hours):
    """Isolate optional lookups from business writes. Never catch a failed business flush."""
    alerts = session.info.pop("alerts", [])
    if not alerts:
        return {}
    session.flush()
    batch = {}
    try:
        with session.begin_nested():
            for notice, event, proposal in alerts:
                source = (getattr(notice, "id", notice), event, proposal)
                for target, _ in targets(session, [source], hours):
                    batch.setdefault(target, source)
    except Exception:
        log.warning("Device alert capture skipped")
        return {}
    return batch


def dispatch(database, batch, deadline):
    """No queue or retry. Close the database connection before any provider I/O."""
    while batch and time.monotonic() < deadline:
        target, source = batch.popitem()
        try:
            with database.sessions.begin() as session:
                device = next(
                    (
                        d
                        for t, d in targets(session, [source], database.push_hours, target.binding)
                        if t == target
                    ),
                    None,
                )
                if device is None:
                    continue
                data = json.loads(database.push_vault.open(device.sealed, context(device)))
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return
            _, title, body = EVENTS[target.event]
            if target.oversight:
                title, body = TRANSFER_OVERSIGHT
            ttl = (
                300
                if target.event
                in {
                    "permissions",
                    "client_created",
                    "package_added",
                    "trainer_created",
                    "trainer_profile",
                    "availability_initial",
                    "availability_changed",
                    "trainer_permissions",
                    "trainer_rates",
                    "trainer_deactivated",
                    "trainer_reactivated",
                    "trainer_reset",
                    "replacement",
                    *ATTENDANCE,
                    "review_admin",
                    "review_trainer",
                    "approved",
                    "rejected",
                    "assigned",
                    "removed",
                    "schedule",
                    "email_failed",
                    "email_unknown",
                }
                else 0
            )
            status = database.push.send(
                data,
                {
                    "title": title,
                    "body": body,
                    "id": str(target.message),
                    "binding": str(target.binding),
                    "ttl": ttl,
                    "expires": int((time.time() + (ttl or remaining)) * 1000),
                },
                min(remaining, 2),
            )
            if status in {404, 410}:
                with database.sessions.begin() as session:
                    session.execute(delete(PushDevice).where(PushDevice.binding == target.binding))
            elif not 200 <= status < 300:
                log.warning("Device alert rejected")
        except Exception:
            log.warning("Device alert skipped or unconfirmed")


def context(device):
    return f"push:{device.session_id}:{device.binding}:{device.endpoint_hash}"


def setup(database, settings):
    database.push = configured(settings)
    database.push_hours = settings.auth_session_hours
    database.push_vault = TokenVault(settings.auth_encryption_keys) if database.push else None
