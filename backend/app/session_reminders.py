"""Select tomorrow's live booking only when the scheduled dispatcher has a send slot."""

from datetime import timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import String, cast, select

from app.email_templates import render
from app.models.email_delivery import EmailDelivery
from app.models.people import Client, ClientPerson, Trainer
from app.models.training import PackagePurchase, TrainingSession
from app.schedule_time import format_end

REMINDER_KIND = "session_reminder"


def due_reminder(session, now, *, retry_key=None):
    """Lock the source through lease creation. Never wait on edits for a fresh candidate."""
    local = now.astimezone(ZoneInfo("Asia/Singapore"))
    if local.hour < 18 or not session.info.get("transactional_email_enabled", False):
        return None

    tomorrow = local.date() + timedelta(days=1)
    # A change of contact, hour or covering Trainer cannot repeat a sent reminder.
    key = (
        "session.reminder:"
        + cast(TrainingSession.id, String)
        + ":"
        + cast(ClientPerson.id, String)
        + ":"
        + tomorrow.isoformat()
    )
    query = (
        select(
            key,
            TrainingSession.starts_at,
            TrainingSession.ends_at,
            ClientPerson.name,
            ClientPerson.email,
            Trainer.name,
        )
        .select_from(TrainingSession)
        .join(Client, Client.id == TrainingSession.client_id)
        .join(ClientPerson, ClientPerson.client_id == Client.id)
        .join(PackagePurchase, PackagePurchase.id == TrainingSession.purchase_id)
        .join(Trainer, Trainer.id == TrainingSession.trainer_id)
        .where(
            TrainingSession.training_date == tomorrow,
            TrainingSession.schedule_state == "booked",
            TrainingSession.status.in_(("scheduled", "planned")),
            PackagePurchase.status == "active",
            PackagePurchase.stage != "archived",
            Client.status == "active",
            Trainer.status == "active",
            ClientPerson.email != "",
            ~ClientPerson.email.regexp_match(r"[\r\n]"),
        )
    )
    if retry_key is None:
        recorded = select(EmailDelivery.id).where(EmailDelivery.event_key == key).exists()
        query = (
            query.where(~recorded)
            .order_by(TrainingSession.starts_at, TrainingSession.id, ClientPerson.position)
            .with_for_update(skip_locked=True)
        )
    else:
        # A busy row must not be mistaken for a cancelled booking on retry.
        query = query.where(key == retry_key).with_for_update(read=True)
    row = session.execute(query.limit(1)).first()
    if row is None:
        return None
    event_key, starts_at, ends_at, name, email, trainer = row
    content = render(
        REMINDER_KIND,
        {
            "name": name,
            "date": tomorrow.isoformat(),
            "time": f"{starts_at:%H:%M} – {format_end(ends_at)}",
            "trainer": trainer,
        },
    )
    return event_key, email, content
