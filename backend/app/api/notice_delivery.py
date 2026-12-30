"""Transaction-local helpers. A receipt is never proof of current authority."""

from datetime import UTC, datetime

from sqlalchemy import inspect

from app.count import quantity
from app.models.communications import Message, MessageReceipt
from app.schedule_time import format_end


def copy_for(notice, user_id):
    return MessageReceipt(
        message_id=notice.id,
        user_id=user_id,
        read_at=datetime.now(UTC) if user_id == notice.actor_id else None,
    )


def changed_labels(row, labels=None):
    labels = labels or {}
    return sorted(
        {
            labels.get(field.key, field.key.replace("_", " ").capitalize())
            for field in inspect(row).attrs
            if field.key not in ("version", "updated_at") and field.history.has_changes()
        }
    )


def purchase_description(principal, purchase, trainer):
    count = purchase.total_sessions
    return (
        f"{quantity(count, 'session')} · {quantity(purchase.validity_days, 'day')}\n"
        f"{purchase.start_date:%d/%m/%Y} – {purchase.end_date:%d/%m/%Y}\n"
        f"Added by {principal.name} ({principal.role.title()})\nPackage Trainer · {trainer.name}"
    )


def slot_text(booking):
    if not booking.training_date:
        return "Open"
    return (
        f"{booking.training_date:%d/%m/%Y} · "
        f"{booking.starts_at:%H:%M}–{format_end(booking.ends_at)}"
    )


ADMIN_LABELS = {
    "clientCreation": "Add and Edit Clients",
    "clientDetails": "Add and Edit Clients",
    "clientLifecycle": "Deactivate and Reactivate Clients",
    "assessments": "Manage Health Forms",
    "clientPackages": "Manage Client Packages",
    "trainerCreation": "Add and Edit Trainers",
    "trainerDetails": "Add and Edit Trainers",
    "trainerAssignment": "Change Package Trainer",
    "trainerLifecycle": "Deactivate and Reactivate Trainers",
    "packageCatalogue": "Manage Package Catalogue",
    "exerciseLibrary": "Manage Exercise Library",
    "content": "Manage Content",
    "remuneration": "Manage Remuneration",
    "trainerRates": "Manage Trainer Rates",
    "trainerGrants": "Manage Trainer Permissions",
    "resetTrainerAuthenticators": "Reset Trainer Authenticators",
}


def access_changes(before, after):
    def permissions(record):
        flags = {}
        for key, blocked in record.approvalNeeded.items():
            label = ADMIN_LABELS.get(key, "Manage Sessions and Schedules")
            flags[label] = flags.get(label, True) and not blocked
        flags.update({ADMIN_LABELS[k]: v for k, v in record.dangerZone.model_dump().items()})
        return flags

    old, new = permissions(before), permissions(after)
    return "\n".join(
        f"{k} · {'Enabled' if v else 'Disabled'}" for k, v in new.items() if v != old[k]
    )


def account_notice(session, principal, user, action, details=""):
    notice = Message(
        kind="admin_account",
        title=f"Admin {action} · {user.name}",
        body=(details + "\n" if details else "") + f"Updated by {principal.name}",
        actor_name=principal.name,
        actor_id=principal.user_id,
    )
    session.add(notice)
    session.flush()
    session.add(copy_for(notice, principal.user_id))
    if user.status == "active":
        session.add(copy_for(notice, user.id))
