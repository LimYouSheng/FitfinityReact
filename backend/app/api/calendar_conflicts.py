"""Calendar checks shared by weekly edits and restoration of retained sessions."""

from sqlalchemy import ARRAY, Date, Time, Uuid, all_, bindparam, column, func, literal, select

from app.models.people import Client
from app.models.training import PackagePurchase, TrainingSession
from app.persistence import occupied_booking_clause


def calendar_conflicts(client_id, proposed, *, moving):
    """Check sorted intervals for one client, then probe the client and trainer calendars."""
    conflicts = set()
    if not proposed:
        return conflicts, None
    # All proposals belong to the same client. The furthest ending interval
    # identifies overlap even for nested intervals and equal start times.
    latest = None
    for day, start, end, identity, _ in proposed:
        if latest is not None and day == latest[0] and start < latest[1]:
            conflicts.update((identity, latest[2]))
            if end <= latest[1]:
                continue
        latest = day, end, identity

    days, starts, ends, ids, trainers = zip(*proposed, strict=True)
    slots = (
        func.unnest(
            bindparam("days", list(days), type_=ARRAY(Date)),
            bindparam("starts", list(starts), type_=ARRAY(Time)),
            bindparam("ends", list(ends), type_=ARRAY(Time)),
            bindparam("ids", list(ids), type_=ARRAY(Uuid)),
            bindparam("trainers", list(trainers), type_=ARRAY(Uuid)),
        )
        .table_valued(
            column("day", Date),
            column("starts", Time),
            column("ends", Time),
            column("id", Uuid),
            column("trainer", Uuid),
        )
        .render_derived()
    )
    occupied = (
        select(TrainingSession.id)
        .join(PackagePurchase, TrainingSession.purchase_id == PackagePurchase.id)
        .join(Client, TrainingSession.client_id == Client.id)
        .where(
            occupied_booking_clause(),
            TrainingSession.training_date == slots.c.day,
            TrainingSession.starts_at < slots.c.ends,
            TrainingSession.ends_at > slots.c.starts,
        )
        .correlate(slots)
    )
    if moving:
        # Ignore the original times of this exact group. Unchanged bookings still block.
        occupied = occupied.where(
            TrainingSession.id != all_(bindparam("moving", list(ids), type_=ARRAY(Uuid)))
        )
    return conflicts, select(slots.c.id, literal("occupied")).where(
        occupied.where(TrainingSession.client_id == client_id).exists()
        | occupied.where(TrainingSession.trainer_id == slots.c.trainer).exists()
    )
