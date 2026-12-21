"""Versioned approval controls with actor-scoped durable reconciliation evidence."""

import hashlib
import json
from uuid import UUID

from pydantic import Field, StrictBool, StrictInt
from sqlalchemy import or_, select, text

from app.alerts import stage
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.notice_delivery import copy_for
from app.api.schemas import Contract
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.api import TrainerApprovalReceipt
from app.models.communications import Message
from app.models.people import StaffUser, Trainer

FIELDS = {
    "availability": "approve_availability",
    "sessionTime": "approve_session_time",
    "trainerReassignment": "approve_session_trainer",
    "fixedWeeklySchedule": "approve_weekly_schedule",
    "addClient": "can_add_client",
    "managePackages": "can_manage_packages",
    "healthFormExchange": "can_exchange_health_forms",
}


class ApprovalControls(Contract):
    availability: StrictBool
    sessionTime: StrictBool
    trainerReassignment: StrictBool
    fixedWeeklySchedule: StrictBool
    addClient: StrictBool
    managePackages: StrictBool = False
    healthFormExchange: StrictBool = True

    def grouped(self):
        fields = ("availability", "sessionTime", "trainerReassignment", "fixedWeeklySchedule")
        return self.model_copy(
            update=dict.fromkeys(fields, any(getattr(self, field) for field in fields))
        )


class SaveApprovals(Contract):
    expectedVersion: StrictInt = Field(ge=1)
    approvalNeeded: ApprovalControls


class ApprovalState(Contract):
    id: UUID
    version: StrictInt = Field(ge=1)
    approvalNeeded: ApprovalControls


def receipt(session, principal, key):
    principal.require_management("trainerGrants")
    # Receipt lookup must serialize with commit even before a new receipt exists.
    session.execute(text("SELECT pg_advisory_xact_lock(714602032)"))
    return session.scalar(
        select(TrainerApprovalReceipt).where(
            TrainerApprovalReceipt.actor_id == principal.user_id,
            TrainerApprovalReceipt.request_key == key,
        )
    )


@supervised_recovery("trainer.approvals")
def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return ApprovalState.model_validate(saved.result)


@supervised(
    "trainerAssignment",
    "trainer.approvals",
    SaveApprovals,
    receipt=receipt,
    target="trainer_id",
    direct_permission="trainerGrants",
)
def save(session, principal, trainer_id, key, body):
    previous = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"id": str(trainer_id), **body.model_dump(mode="json", exclude_unset=True)},
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()
    if previous:
        if previous.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "Review this request before retrying.", 409)
        return ApprovalState.model_validate(previous.result)
    trainer = session.scalar(select(Trainer).where(Trainer.id == trainer_id).with_for_update())
    if trainer is None:
        raise unavailable()
    if trainer.version != body.expectedVersion:
        raise conflict()
    # An older installed app can only edit the five controls it displayed.
    controls = body.approvalNeeded
    if "healthFormExchange" not in controls.model_fields_set:
        controls = controls.model_copy(
            update={"healthFormExchange": trainer.can_exchange_health_forms}
        )
    if "managePackages" not in controls.model_fields_set:
        controls = controls.model_copy(update={"managePackages": trainer.can_manage_packages})
    controls = controls.grouped()
    before = {field: getattr(trainer, column) for field, column in FIELDS.items()}
    for field, column in FIELDS.items():
        setattr(trainer, column, getattr(controls, field))
    trainer.version += 1
    session.flush()
    result = ApprovalState(id=trainer.id, version=trainer.version, approvalNeeded=controls)
    session.add(
        TrainerApprovalReceipt(
            request_key=key,
            request_sha256=digest,
            trainer_id=trainer.id,
            previous=before,
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    after = controls.model_dump()
    if before == after:
        return result

    def enabled(values):
        return {
            "Add and Edit Clients": values["addClient"],
            "Manage Client Packages": values["managePackages"],
            "Manage Health Forms": values["healthFormExchange"],
            "Manage Schedules": not any(
                values[key]
                for key in (
                    "availability",
                    "sessionTime",
                    "trainerReassignment",
                    "fixedWeeklySchedule",
                )
            ),
        }

    old, new = enabled(before), enabled(after)
    details = "\n".join(
        f"{key} · {'Enabled' if val else 'Disabled'}" for key, val in new.items() if old[key] != val
    )
    if not details:
        return result
    notice = Message(
        kind="trainer_permissions",
        title=f"Permissions updated · {trainer.name}",
        body=f"{details}\nUpdated by {principal.name}",
        trainer_id=trainer.id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    stage(session, notice, "permissions")
    stage(session, notice, "trainer_permissions")
    session.flush()
    for user_id in session.scalars(
        select(StaffUser.id).where(
            StaffUser.status == "active",
            or_(
                (
                    (StaffUser.role == "owner")
                    | ((StaffUser.role == "admin") & (StaffUser.id == principal.user_id))
                ),
                StaffUser.id == trainer.user_id,
            ),
        )
    ):
        session.add(copy_for(notice, user_id))
    return result
