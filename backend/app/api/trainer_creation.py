"""Trainer records and staff access; require explicit pay and grant authority."""

import hashlib
from datetime import UTC, datetime, time, timedelta
from functools import partial
from typing import Literal
from uuid import UUID, uuid4

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import Field, StrictStr, field_validator, model_validator
from sqlalchemy import select, text

from app.alerts import stage
from app.api.admin_supervision import proposal_outcome, supervised
from app.api.dependencies import authorized_transaction
from app.api.notice_delivery import copy_for
from app.api.schemas import Contract
from app.api.staff_authority import lock_trainer_pair
from app.api.staff_provisioning import locked, provision, reserve_invitation, staff_transaction
from app.api.staff_schemas import NewAdmin, check_qualifications
from app.api.trainer_approvals import FIELDS, ApprovalControls
from app.api.trainer_availability import AvailabilityWindow, SaveAvailability
from app.api.trainer_rates import RateValues
from app.api.validation import valid_text
from app.auth.errors import AuthError
from app.authorization import unavailable
from app.models.communications import Message
from app.models.people import StaffUser, Trainer, TrainerAvailability
from app.models.staff import StaffInvitation
from app.opening_hours import require_open

DEFAULT_RATES = {"peak": 8000, "offPeak": 5500}


class NewTrainer(NewAdmin):
    trainerType: StrictStr = Field(min_length=1, max_length=120)
    qualifications: StrictStr = Field(max_length=10000)
    publicProfile: Literal["Visible", "Hidden"]
    rates: RateValues | None = None
    slots: list[AvailabilityWindow] = Field(max_length=10080)
    approvalNeeded: ApprovalControls

    _qualifications = field_validator("qualifications")(check_qualifications)

    @field_validator("trainerType")
    @classmethod
    def nonblank_type(cls, value):
        if not valid_text(value, 120, required=True):
            raise ValueError("Trainer type is required")
        return value.strip()

    @model_validator(mode="after")
    def approved_availability(self):
        SaveAvailability(expectedVersion=1, slots=self.slots)
        return self


class TrainerCreated(Contract):
    id: UUID
    invitation: Literal["pending", "sending", "sent", "unknown"]


def allowed(principal, body=None):
    principal.operations()
    if body is not None:
        controls = body.approvalNeeded
        if (
            not controls.availability
            or not controls.sessionTime
            or not controls.trainerReassignment
            or not controls.fixedWeeklySchedule
            or controls.addClient
            or controls.managePackages
            or not controls.healthFormExchange
        ):
            principal.require_management("trainerGrants")
        if not principal.manages("trainerRates") and "rates" in body.model_fields_set:
            raise AuthError("forbidden", "Trainer pay rates are restricted.", 403)
        if (principal.role == "owner" or "rates" in body.model_fields_set) and body.rates is None:
            raise AuthError("invalid_request", "Review the trainer pay rates.", 422)


def locked_trainer(session, key, actor_id, digest):
    invitation = locked(session, key, actor_id, digest)
    return invitation, active_target(session, invitation)


def active_target(session, invitation):
    user, trainer = lock_trainer_pair(session, invitation.user_id, read=True)
    if (
        user is None
        or user.role != "trainer"
        or user.status != "active"
        or trainer is None
        or trainer.status != "active"
    ):
        raise AuthError("STAFF_INACTIVE", "This account is unavailable for invitation.", 409)
    return user


def result(session, user, invitation):
    trainer_id = session.scalar(select(Trainer.id).where(Trainer.user_id == user.id))
    if trainer_id is None or user.role != "trainer":
        raise unavailable()
    return TrainerCreated(id=trainer_id, invitation=invitation.status)


def reconcile(request, key):
    with authorized_transaction(request) as (session, principal):
        allowed(principal)
        invitation = session.scalar(
            select(StaffInvitation).where(
                StaffInvitation.request_key == key,
                StaffInvitation.actor_id == principal.user_id,
            )
        )
        if invitation is None:
            pending = proposal_outcome(session, principal, key, "trainer.create")
            if pending is not None:
                return pending
            raise unavailable()
        user = session.get(StaffUser, invitation.user_id)
        # Reading an existing result must not retry setup or resend an invitation.
        return result(session, user, invitation)


def invitation_receipt(session, principal, key):
    return session.scalar(
        select(StaffInvitation).where(
            StaffInvitation.request_key == key, StaffInvitation.actor_id == principal.user_id
        )
    )


@supervised("trainerCreation", "trainer.create", NewTrainer, receipt=invitation_receipt)
def reserve(session, principal, key, body):
    """Reserve profile and invitation atomically; provider delivery runs only after commit."""
    allowed(principal, body)
    # Keep the original invitation digest when replaying a pre-0063 request.
    omitted = {"managePackages", "healthFormExchange"} - body.approvalNeeded.model_fields_set
    serialized = body.model_dump_json(exclude={"approvalNeeded": omitted} if omitted else None)
    digest = hashlib.sha256(("trainer.create/" + serialized).encode()).hexdigest()
    now = datetime.now(UTC)
    session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:actor, 0))"),
        {"actor": str(principal.user_id)},
    )
    invitation = reserve_invitation(session, key, principal.user_id, digest, body.email, now)
    if invitation is None:
        for slot in body.slots:
            require_open(
                slot.weekday, time.fromisoformat(slot.startsAt), time.fromisoformat(slot.endsAt)
            )
        user = StaffUser(name=body.name, email=body.email, role="trainer")
        session.add(user)
        session.flush()
        rates = body.rates.model_dump() if body.rates is not None else DEFAULT_RATES
        trainer = Trainer(
            awaiting_availability=not body.slots,
            user_id=user.id,
            name=body.name,
            email=body.email,
            phone_country_code=body.phone_country_code,
            phone_number=body.phone_number,
            birthday=body.birthday,
            gender=body.gender,
            trainer_type=body.trainerType,
            qualifications=body.qualifications.strip(),
            public_profile=body.publicProfile == "Visible",
            peak_rate_cents=rates["peak"],
            off_peak_rate_cents=rates["offPeak"],
            **{
                column: getattr(body.approvalNeeded.grouped(), field)
                for field, column in FIELDS.items()
            },
        )
        session.add(trainer)
        session.flush()
        for slot in body.slots:
            session.add(
                TrainerAvailability(
                    trainer_id=trainer.id,
                    weekday=slot.weekday,
                    starts_at=time.fromisoformat(slot.startsAt),
                    ends_at=time.fromisoformat(slot.endsAt),
                )
            )
        invitation = StaffInvitation(
            first_sign_in_pending=True,
            user_id=user.id,
            request_key=key,
            request_sha256=digest,
            actor_id=principal.user_id,
            actor_name=principal.name,
            status="pending",
        )
        notify(session, principal, trainer)
        # Flush the new invitation with its lease at commit. An approved proposal
        # reserves without a lease until the deciding Owner starts delivery.
        session.add(invitation)
    else:
        user = active_target(session, invitation)
    return user, invitation


def require_invitations(request):
    if not request.app.state.auth_settings.staff_invitations_enabled:
        raise AuthError(
            "INVITATIONS_UNAVAILABLE", "Staff invitations are not ready. Contact support.", 503
        )


def create(body: NewTrainer, request: Request, key: UUID):
    with staff_transaction(request) as (_, principal):
        allowed(principal, body)
        require_invitations(request)
    request.app.state.invitations.check_configuration()
    with staff_transaction(request) as (session, principal):
        require_invitations(request)
        reserved = reserve(session, principal, key, body)
        if isinstance(reserved, JSONResponse):
            return reserved
        user, invitation = reserved
        action = prepare_invitation(request, session, body, user, invitation, staff_transaction)
    return action() if callable(action) else action


def complete(request, key, body, *, transaction):
    """An Owner decision starts a separate request and must validate configuration again."""
    require_invitations(request)
    request.app.state.invitations.check_configuration()
    with transaction(request) as (session, principal):
        allowed(principal)
        invitation = session.scalar(
            select(StaffInvitation)
            .where(
                StaffInvitation.request_key == key, StaffInvitation.actor_id == principal.user_id
            )
            .with_for_update()
        )
        if invitation is None:
            raise unavailable()
        user = active_target(session, invitation)
        action = prepare_invitation(request, session, body, user, invitation, transaction)
    return action() if callable(action) else action


def prepare_invitation(request, session, body, user, invitation, transaction):
    """Claim the locked reservation now. Run external setup only after a successful commit."""
    now, lease = datetime.now(UTC), uuid4()
    key = invitation.request_key
    if invitation.status == "sending" and invitation.lease_until <= now:
        invitation.status = "unknown"
        invitation.lease_id = invitation.lease_until = None
    if invitation.status in {"sent", "unknown", "sending"}:
        return result(session, user, invitation)
    if invitation.lease_until and invitation.lease_until > now:
        raise AuthError("INVITATION_BUSY", "Account setup is in progress. Try again shortly.", 409)
    invitation.lease_id, invitation.lease_until = lease, now + timedelta(seconds=60)
    if user.email != body.email:
        raise AuthError("STAFF_IDENTITY_CONFLICT", "The reviewed invitation address changed.", 409)
    user_id, name, email = user.id, body.name, body.email
    return partial(
        provision,
        request,
        key,
        invitation.request_sha256,
        lease,
        user_id,
        name,
        email,
        authorize=allowed,
        lock_target=locked_trainer,
        project=result,
        transaction=transaction,
    )


def notify(session, principal, trainer):
    owners = session.scalars(
        select(StaffUser.id).where(StaffUser.role == "owner", StaffUser.status == "active")
    ).all()
    if principal.role == "admin":
        owners.append(principal.user_id)
    deliveries = []
    for title, body, recipients in [
        (
            f"New trainer created: {trainer.name}",
            "Trainer profile, rates and permissions saved. Availability is pending."
            if trainer.awaiting_availability
            else "Trainer profile, rates, availability and permissions saved.",
            owners,
        ),
        (
            "Welcome to OneFitfinity",
            "Add your availability to start receiving session assignments."
            if trainer.awaiting_availability
            else "Your profile is ready for client assignments.",
            [trainer.user_id],
        ),
    ]:
        notice = Message(
            kind="trainer_created",
            title=title,
            body=body,
            trainer_id=trainer.id,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(notice)
        if recipients is owners:
            notice.body += f"\nCreated by {principal.name}"
            stage(session, notice, "trainer_created")
        deliveries.append((notice, recipients))
    session.flush()
    session.add_all(
        copy_for(notice, user_id) for notice, recipients in deliveries for user_id in recipients
    )
