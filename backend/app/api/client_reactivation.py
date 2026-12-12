"""Read-only retained-calendar review shared by client and individual purchase restoration."""

import hashlib
import json
from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator
from sqlalchemy import (
    ARRAY,
    Date,
    Time,
    Uuid,
    any_,
    bindparam,
    column,
    func,
    literal,
    select,
    union_all,
)
from sqlalchemy.orm import load_only

from app.api.client_deactivation import target
from app.api.client_matching import MatchRequest
from app.api.directory import bounded
from app.api.schemas import Contract
from app.auth.errors import AuthError
from app.authorization import conflict, unavailable
from app.models.people import Client, LifecycleEvent, Trainer
from app.models.training import Acknowledgement, CreditDebit, PackagePurchase, TrainingSession
from app.persistence import occupied_booking_clause


class ReactivationDates(Contract):
    expected: str = Field(pattern=r"^[0-9a-f]{64}$")
    dates: dict[UUID, date] = Field(max_length=2000)

    @field_validator("dates", mode="before")
    @classmethod
    def calendar_dates(cls, value):
        if not isinstance(value, dict):
            raise ValueError("Review each replacement date")
        for day in value.values():
            MatchRequest.calendar_date(day)
        return value


class RetainedSession(Contract):
    id: UUID
    version: int
    purchaseId: UUID
    trainerId: UUID
    trainerName: str
    scheduleState: Literal["booked", "open"]
    originalDate: date | None
    date: date | None
    startsAt: str | None
    endsAt: str | None
    locked: bool
    error: str | None


class ClientReactivationReview(Contract):
    id: UUID
    version: int
    name: str
    expected: str
    purchaseIds: list[UUID]
    rows: list[RetainedSession]
    packageError: str | None


class PackageReactivationReview(ClientReactivationReview):
    packageId: UUID


def calendar_evidence(session, client_id, bookings, retained, dates):
    """Read finality for the full review and occupancy for proposed slots after all locks."""
    if not bookings:
        return set(), set(), set()
    acknowledged, debited = set(), set()
    ids = any_(bindparam("review_ids", list(bookings), type_=ARRAY(Uuid)))
    checks = [
        select(Acknowledgement.session_id, literal("signed")).where(
            Acknowledgement.session_id == ids
        ),
        select(CreditDebit.session_id, literal("debited")).where(CreditDebit.session_id == ids),
    ]
    conflicts, occupied = occupied_slots(client_id, retained, dates)
    if occupied is not None:
        checks.append(occupied)
    groups = {"signed": acknowledged, "debited": debited, "occupied": conflicts}
    for booking_id, kind in session.execute(union_all(*checks)):
        groups[kind].add(booking_id)
    return conflicts, acknowledged, debited


def occupied_slots(client_id, retained, dates):
    """Mark internal overlaps and return a query for external conflicts."""
    proposed = sorted(
        (dates.get(row.id, row.training_date), row.starts_at, row.ends_at, row.id, row.trainer_id)
        for row in retained
        if row.schedule_state == "booked"
    )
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

    # A retained row is unfinished and either its client or its purchase is
    # inactive, so it cannot also satisfy occupied_booking_clause(). Check
    # external occupancy after acquiring Trainer locks, at the proposed times.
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
    return conflicts, select(slots.c.id, literal("occupied")).where(
        occupied.where(TrainingSession.client_id == client_id).exists()
        | occupied.where(TrainingSession.trainer_id == slots.c.trainer).exists()
    )


def review(session, principal, identity, body=None, *, write=False, package_id=None):
    return prepare(session, principal, identity, body, write=write, package_id=package_id)[0]


def prepare(session, principal, identity, body, *, write, package_id=None):
    """Return the same locked objects to the writer for the lifetime of this transaction."""
    principal.operations()
    client, purchases = target(session, identity, write=write)
    if client.status != ("active" if package_id is not None else "inactive"):
        raise conflict()
    selected = next((p for p in purchases if p.id == package_id), None)
    if package_id is not None:
        if selected is None:
            raise unavailable()
        if selected.status != "inactive":
            raise conflict()
    calendar = select(TrainingSession)
    if not write:
        # The preview needs no comments, summaries or sharing history.
        calendar = calendar.options(
            load_only(
                TrainingSession.id,
                TrainingSession.version,
                TrainingSession.trainer_id,
                TrainingSession.purchase_id,
                TrainingSession.status,
                TrainingSession.schedule_state,
                TrainingSession.training_date,
                TrainingSession.starts_at,
                TrainingSession.ends_at,
            )
        )
    bookings = bounded(
        session,
        calendar.where(TrainingSession.client_id == identity)
        .order_by(TrainingSession.id)
        .with_for_update(read=not write),
    )
    trainers = {
        t.id: t
        for t in bounded(
            session,
            select(Trainer)
            .options(load_only(Trainer.id, Trainer.version, Trainer.status, Trainer.name))
            .where(Trainer.id.in_({b.trainer_id for b in bookings}))
            .order_by(Trainer.id)
            .with_for_update(read=not write),
        )
    }
    if package_id is not None:
        restoring = [selected]
    else:
        inactive = [p for p in purchases if p.status == "inactive" and p.lifecycle_event_id]
        causal = (
            set(
                session.scalars(
                    select(LifecycleEvent.id).where(
                        LifecycleEvent.id.in_([p.lifecycle_event_id for p in inactive]),
                        LifecycleEvent.reason == "client",
                    )
                )
            )
            if inactive
            else set()
        )
        restoring = [p for p in inactive if p.lifecycle_event_id in causal]
    active_ids = {p.id for p in purchases if p.status == "active"} | {p.id for p in restoring}
    by_id = {b.id: b for b in bookings}
    dates = body.dates if body else {}
    retained = [
        b
        for b in bookings
        if b.purchase_id in active_ids
        and (package_id is None or b.purchase_id == package_id)
        and b.status in {"scheduled", "planned"}
    ]
    conflicts, acknowledged, debited = calendar_evidence(session, identity, by_id, retained, dates)
    evidence = {
        "client": [str(client.id), client.version, str(client.trainer_id), client.status],
        "purchases": [
            [
                str(p.id),
                p.version,
                p.status,
                str(p.lifecycle_event_id),
                str(p.start_date),
                str(p.end_date),
            ]
            for p in purchases
        ],
        "sessions": [
            [
                str(b.id),
                b.version,
                str(b.purchase_id),
                str(b.trainer_id),
                b.status,
                b.schedule_state,
                str(b.training_date),
                str(b.starts_at),
                str(b.ends_at),
                b.id in acknowledged,
                b.id in debited,
            ]
            for b in bookings
        ],
        "trainers": [[str(t.id), t.version, t.status] for t in trainers.values()],
    }
    if package_id is not None:
        evidence["packageId"] = str(package_id)
    expected = hashlib.sha256(json.dumps(evidence, sort_keys=True).encode()).hexdigest()
    if body is not None and body.expected != expected:
        raise conflict()
    if set(dates) - {b.id for b in retained}:
        raise AuthError("invalid_request", "Review only retained unfinished sessions.", 422)
    package_error = None  # Independent purchases may have overlapping validity.
    rows = []
    for booking in retained:
        day = (
            None
            if booking.schedule_state == "open"
            else dates.get(booking.id, booking.training_date)
        )
        trainer = trainers[booking.trainer_id]
        locked = booking.id in acknowledged or booking.id in debited
        error = None
        if booking.schedule_state == "open" and booking.id in dates:
            error = "Schedule an open session through Change ad-hoc date/time after reactivation."
        elif trainer.status != "active":
            error = "Reactivate the assigned trainer before restoring this session."
        elif locked and day != booking.training_date:
            error = "Acknowledged sessions cannot be rescheduled."
        elif booking.id in conflicts:
            error = "Conflicts with another booking for this trainer or client. Choose a free date."
        rows.append(
            RetainedSession(
                id=booking.id,
                version=booking.version,
                purchaseId=booking.purchase_id,
                trainerId=booking.trainer_id,
                trainerName=trainer.name,
                scheduleState=booking.schedule_state,
                originalDate=booking.training_date,
                date=day,
                startsAt=booking.starts_at.strftime("%H:%M") if booking.starts_at else None,
                endsAt=booking.ends_at.strftime("%H:%M") if booking.ends_at else None,
                locked=locked,
                error=error,
            )
        )
    response = PackageReactivationReview if package_id is not None else ClientReactivationReview
    view = response(
        id=client.id,
        version=client.version,
        name=client.name,
        expected=expected,
        purchaseIds=[p.id for p in restoring],
        rows=rows,
        packageError=package_error,
        **({"packageId": package_id} if package_id is not None else {}),
    )
    return view, client, restoring, by_id
