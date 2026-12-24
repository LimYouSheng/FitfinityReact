"""Stored role/assignment policy shared by HTTP services; callers cannot supply authority."""

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import exists, func, or_, select, text, true
from sqlalchemy.orm import Session

from app.auth.errors import AuthError
from app.models.admin_management import AdminApprovalRequirement
from app.models.people import Client, Trainer
from app.models.session_attribution import (
    SessionTrainerAttribution,
)
from app.models.training import (
    AssignmentChange,
    AssignmentEvent,
    CreditDebit,
    PackagePurchase,
    TrainingSession,
)


def unavailable():
    return AuthError("not_found", "The requested resource was not found.", 404)


def intake_assignment(principal):
    return (
        Client.requires_intake
        & (Client.trainer_id == principal.trainer_id)
        & ~exists().where(PackagePurchase.client_id == Client.id)
    )


def client_profile_scope(principal):
    """Keep full-profile navigation separate from temporary or historical session access."""
    return (
        true()
        if principal.manages_operations
        else intake_assignment(principal)
        | exists().where(
            PackagePurchase.client_id == Client.id,
            PackagePurchase.trainer_id == principal.trainer_id,
        )
    )


def active_cover(principal):
    """A read grant tied to a live booking, never an assignment or a write grant."""
    if principal.role != "trainer" or not principal.trainer_id:
        return False
    return (Client.status == "active") & exists(
        select(TrainingSession.id)
        .join(PackagePurchase, PackagePurchase.id == TrainingSession.purchase_id)
        .where(
            TrainingSession.client_id == Client.id,
            PackagePurchase.client_id == Client.id,
            PackagePurchase.trainer_id != principal.trainer_id,
            PackagePurchase.status == "active",
            TrainingSession.trainer_id == principal.trainer_id,
            TrainingSession.status.in_(("scheduled", "planned")),
        )
        .correlate(Client)
    )


def client_view_scope(principal):
    """Direct profile reads only. Do not widen the permanent roster."""
    return client_profile_scope(principal) | active_cover(principal)


def profile_reader(session, principal, identity, *, forms=False):
    """Lock in client-first order and verify the grant again after any lock wait."""
    client = session.scalar(
        select(Client)
        .where(Client.id == identity, client_view_scope(principal))
        .with_for_update(read=True)
    )
    if client is None:
        raise unavailable()
    permanent = (
        (intake_assignment(principal) | _assigned_purchase(principal, started=False))
        if forms and not principal.manages_operations
        else coaching_scope(principal)
    )
    if session.scalar(
        select(Client.id).where(Client.id == identity, permanent | active_cover(principal))
    ) is None or (forms and not principal.manages_operations and client.status != "active"):
        raise unavailable()
    return client


def conflict():
    return AuthError(
        "state_conflict", "Record changed or is read-only. Refresh and review it.", 409
    )


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    name: str
    role: str
    trainer_id: UUID | None
    admin_grants: frozenset[str] = frozenset()

    @classmethod
    def from_staff(cls, user, trainer_id=None):
        grants = (
            frozenset(k for k, enabled in user.danger_zone.items() if enabled)
            if user.role == "admin"
            else frozenset()
        )
        return cls(user.id, user.name, user.role, trainer_id, grants)

    def manages(self, area):
        return self.role == "owner" or (self.role == "admin" and area in self.admin_grants)

    def require_management(self, area):
        if not self.manages(area):
            raise AuthError("forbidden", "This action requires Owner permission.", 403)

    @property
    def manages_operations(self):
        return self.role in {"owner", "admin"}

    def operations(self):
        if not self.manages_operations:
            raise AuthError("forbidden", "This action requires operational access.", 403)

    def owner(self):
        if self.role != "owner":
            raise AuthError("forbidden", "This action is available to the owner.", 403)


def require_client_management(session, principal):
    """Lock the current Owner grant shared by creation and assigned-client contact edits."""
    if principal.manages_operations:
        return
    if not _active_trainer(session, principal).can_add_client:
        raise AuthError("forbidden", "Ask the owner to enable Add and Edit Clients.", 403)


def can_manage_forms(session, principal):
    if principal.role == "owner":
        return True
    if principal.role == "admin":
        rule = session.get(
            AdminApprovalRequirement,
            (principal.user_id, "assessments"),
            with_for_update={"read": True},
            populate_existing=True,
        )
        return not rule or not rule.required
    return (
        principal.role == "trainer"
        and _active_trainer(session, principal).can_exchange_health_forms
    )


def require_form_exchange(session, principal):
    if not can_manage_forms(session, principal):
        raise AuthError("forbidden", "Manage Health Forms is disabled.", 403)


def require_form_read(session, principal):
    if not principal.manages_operations:
        _active_trainer(session, principal)


def require_package_management(session, principal):
    if (
        not principal.manages_operations
        and not _active_trainer(session, principal).can_manage_packages
    ):
        raise AuthError("forbidden", "Ask the owner to enable Manage Client Packages.", 403)


def _active_trainer(session, principal):
    trainer = session.scalar(
        select(Trainer)
        .where(Trainer.id == principal.trainer_id, Trainer.user_id == principal.user_id)
        .with_for_update(read=True)
        .execution_options(populate_existing=True)
    )
    if principal.role != "trainer" or trainer is None or trainer.status != "active":
        raise AuthError("forbidden", "Active trainer access required.", 403)
    return trainer


def client_scope(principal: Principal):
    if principal.manages_operations:
        return true()
    return or_(
        Client.trainer_id == principal.trainer_id,
        exists().where(
            PackagePurchase.client_id == Client.id,
            PackagePurchase.trainer_id == principal.trainer_id,
        ),
        exists().where(
            AssignmentEvent.client_id == Client.id,
            or_(
                AssignmentEvent.old_trainer_id == principal.trainer_id,
                AssignmentEvent.new_trainer_id == principal.trainer_id,
            ),
        ),
    )


def coaching_scope(principal: Principal):
    """Coaching access starts on the assigned purchase's first day."""
    return _assigned_purchase(principal, started=True)


def _assigned_purchase(principal: Principal, *, started: bool):
    """A contact correction can precede the first session. Notes cannot."""

    if principal.manages_operations:
        return true()
    today = text("(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Singapore')::date")
    return exists().where(
        PackagePurchase.client_id == Client.id,
        PackagePurchase.trainer_id == principal.trainer_id,
        PackagePurchase.status == "active",
        PackagePurchase.start_date <= today if started else true(),
        select(func.count(CreditDebit.id))
        .where(CreditDebit.purchase_id == PackagePurchase.id)
        .correlate(PackagePurchase)
        .scalar_subquery()
        < PackagePurchase.total_sessions,
    )


def can_coach_client(session: Session, principal: Principal, identity: UUID):
    return (
        session.scalar(select(Client.id).where(Client.id == identity, coaching_scope(principal)))
        is not None
    )


def report_purchase(session, principal, client_id, purchase_id):
    """A profile read or a separate purchase cannot confer progress sharing rights."""
    purchase = session.scalar(
        select(PackagePurchase)
        .where(PackagePurchase.id == purchase_id, PackagePurchase.client_id == client_id)
        .with_for_update(read=True)
        .execution_options(populate_existing=True)
    )
    if purchase is None or (
        not principal.manages_operations and purchase.trainer_id != principal.trainer_id
    ):
        raise unavailable()
    return purchase


def client_record(session: Session, principal: Principal, identity: UUID, *, write=False):
    record = session.scalar(
        select(Client)
        .where(Client.id == identity, client_scope(principal))
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )
    if record is None:
        raise unavailable()
    if write and record.status != "active":
        raise conflict()
    return record


def trainer_record(session: Session, principal: Principal, identity: UUID, *, write=False):
    if not principal.manages_operations and principal.trainer_id != identity:
        raise unavailable()
    record = session.scalar(
        select(Trainer)
        .where(Trainer.id == identity)
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )
    if record is None:
        raise unavailable()
    if write and record.status != "active":
        raise conflict()
    return record


def package_session_scope(principal):
    """Only the current package Trainer oversees all bookings of this purchase."""
    return (
        exists()
        .where(
            PackagePurchase.id == TrainingSession.purchase_id,
            PackagePurchase.trainer_id == principal.trainer_id,
        )
        .correlate(TrainingSession)
    )


def session_scope(principal: Principal):
    if principal.manages_operations:
        return true()
    # A temporary handoff is audit history, never an enduring read grant. Keep
    # independent permanent relationships and the actual performing Trainer.
    return or_(
        TrainingSession.trainer_id == principal.trainer_id,
        package_session_scope(principal),
        exists().where(
            SessionTrainerAttribution.session_id == TrainingSession.id,
            SessionTrainerAttribution.performed_by_trainer_id == principal.trainer_id,
        ),
        exists()
        .where(
            PackagePurchase.id == TrainingSession.purchase_id,
            PackagePurchase.purchased_trainer_id == principal.trainer_id,
        )
        .correlate(TrainingSession),
        exists().where(
            AssignmentChange.purchase_id == TrainingSession.purchase_id,
            AssignmentChange.session_id.is_(None),
            or_(
                AssignmentChange.old_trainer_id == principal.trainer_id,
                AssignmentChange.new_trainer_id == principal.trainer_id,
            ),
        ),
    )


def limited_session_client(principal, record, client, purchase):
    """Permit only active current session cover to expose minimal client names."""
    return (
        record.status in {"scheduled", "planned"}
        and client.status == "active"
        and purchase.status == "active"
        and (principal.manages_operations or record.trainer_id == principal.trainer_id)
    )


def session_write_actor(principal, record, purchase, *, allow_final_notes=False):
    """Retain historical evidence without granting terminal cover coaching edits."""
    return principal.manages_operations or (
        record.trainer_id == principal.trainer_id
        and (
            not allow_final_notes
            or record.status not in {"completed", "cancelled"}
            or purchase.trainer_id == principal.trainer_id
        )
    )


def session_write_state(record, client, purchase, *, allow_final_notes=False):
    """Keep inactive scope and finality checks shared with the conditional read grants."""
    return (
        client.status == "active"
        and purchase.status == "active"
        and (allow_final_notes or record.status not in {"completed", "cancelled"})
    )


def session_record(
    session: Session, principal: Principal, identity: UUID, *, write=False, allow_final_notes=False
):
    return session_aggregate(
        session, principal, identity, write=write, allow_final_notes=allow_final_notes
    )[0]


def session_aggregate(
    session: Session, principal: Principal, identity: UUID, *, write=False, allow_final_notes=False
):
    """Retain the client and purchase already locked for the session access check."""
    found = session.get(TrainingSession, identity)
    if found is None:
        raise unavailable()
    # Match lifecycle writers' client -> purchase -> session lock order. Session access
    # must not depend on permission to open the full client profile.
    client = session.scalar(
        select(Client)
        .where(Client.id == found.client_id)
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )
    purchase = session.scalar(
        select(PackagePurchase)
        .where(PackagePurchase.id == found.purchase_id)
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )
    record = session.scalar(
        select(TrainingSession)
        .where(TrainingSession.id == identity, session_scope(principal))
        .with_for_update(read=not write)
        .execution_options(populate_existing=True)
    )
    if record is None:
        raise unavailable()
    if write:
        if not session_write_actor(
            principal, record, purchase, allow_final_notes=allow_final_notes
        ):
            raise unavailable()
        if not session_write_state(record, client, purchase, allow_final_notes=allow_final_notes):
            raise conflict()
    return record, client, purchase


def assigned_client(session, principal, identity, *, write=False):
    record = client_record(session, principal, identity, write=write)
    if not principal.manages_operations and (
        record.status != "active"
        or session.scalar(
            select(Client.id).where(
                Client.id == identity,
                intake_assignment(principal) | _assigned_purchase(principal, started=False),
            )
        )
        is None
    ):
        raise unavailable()
    return record


def client_write(session: Session, principal: Principal, identity: UUID, *, coaching=False):
    """Authorize general-data or assigned-Trainer coaching updates."""
    if not coaching:
        require_client_management(session, principal)
    record = client_record(session, principal, identity, write=True)
    scope = _assigned_purchase(principal, started=coaching)
    if not coaching:
        scope = scope | intake_assignment(principal)
    if session.scalar(select(Client.id).where(Client.id == identity, scope)) is None:
        raise unavailable()
    return record
