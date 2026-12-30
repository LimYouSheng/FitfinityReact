"""Operational staff preview real purchased dates; no reservation or clinical data."""

import re
from collections import defaultdict
from datetime import date, time, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, StrictBool, StrictInt, StrictStr, field_validator, model_validator
from sqlalchemy import func, or_, select

from app.api.admin_supervision import require_admin_access
from app.api.directory import MAX_RECORDS, bounded
from app.api.schemas import Contract
from app.auth.errors import AuthError
from app.authorization import (
    conflict,
    require_client_management,
    require_package_management,
    unavailable,
)
from app.models.people import Client, Trainer, TrainerAvailability
from app.models.training import (
    PackagePurchase,
    PackageTemplate,
    PackageTemplateRevision,
    TrainingSession,
)
from app.opening_hours import DAYS, intersect
from app.persistence import occupied_booking_clause
from app.purchase_schedule import (
    DEFAULT_SESSION_MINUTES,
    CadenceUnavailable,
    DatedSlot,
    WeeklySlot,
    covered,
    default_schedule,
    generated_dates,
    matching_windows,
    overlaps,
    shared_windows,
)
from app.schedule_time import format_end, parse_end, valid_interval

CLOCK = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"
Day = Literal["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class Preference(Contract):
    days: list[Day] = Field(min_length=1, max_length=7)
    from_: StrictStr = Field(alias="from", pattern=CLOCK)
    to: StrictStr = Field(pattern=CLOCK)

    @model_validator(mode="after")
    def interval(self):
        if not valid_interval(self.from_, self.to) or len(set(self.days)) != len(self.days):
            raise ValueError("Choose unique days and a From time earlier than To")
        return self

    def slots(self):
        return [
            WeeklySlot(DAYS.index(day), time.fromisoformat(self.from_), parse_end(self.to))
            for day in self.days
        ]


class PurchaseRequest(Contract):
    packageId: UUID
    packageVersion: StrictInt = Field(ge=1)
    startDate: date
    sessionsPerWeek: StrictInt = Field(ge=1, le=7)
    genderPreference: Literal[
        "No gender preference", "Female trainer preferred", "Male trainer preferred"
    ]
    clientPreferences: list[Preference] = Field(min_length=1, max_length=100)

    @field_validator("startDate", mode="before")
    @classmethod
    def calendar_date(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("A calendar date is required")
        return value


class MatchRequest(PurchaseRequest):
    includeWindows: StrictBool = False
    sessionMinutes: StrictInt = Field(default=DEFAULT_SESSION_MINUTES, ge=1, lt=1440)


class MatchedSlot(Contract):
    day: Day
    from_: StrictStr = Field(alias="from", pattern=CLOCK)
    to: StrictStr = Field(pattern=CLOCK)

    @model_validator(mode="after")
    def interval(self):
        if not valid_interval(self.from_, self.to):
            raise ValueError("Choose a From time earlier than To")
        return self


class TrainerMatch(Contract):
    trainerId: UUID
    trainerVersion: int
    trainerName: str | None = Field(default=None, exclude_if=lambda value: value is None)
    matches: int
    total: int
    schedule: list[MatchedSlot]
    windows: list[list[MatchedSlot]] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


def displayed(slot):
    return MatchedSlot(
        day=DAYS[slot.weekday],
        **{"from": slot.starts_at.strftime("%H:%M"), "to": format_end(slot.ends_at)},
    )


class MatchResult(Contract):
    matches: list[TrainerMatch]


def require_future_start(session, start):
    today = (
        session.scalar(select(func.clock_timestamp())).astimezone(ZoneInfo("Asia/Singapore")).date()
    )
    if start <= today:
        raise AuthError("invalid_request", "Choose a future availability date.", 422)


def package_terms(session, body):
    template = session.scalar(
        select(PackageTemplate)
        .where(PackageTemplate.id == body.packageId)
        .with_for_update(read=True)
    )
    if template is None:
        raise unavailable()
    if template.status != "active" or template.version != body.packageVersion:
        raise conflict()
    terms = session.scalar(
        select(PackageTemplateRevision)
        .where(PackageTemplateRevision.template_id == template.id)
        .order_by(PackageTemplateRevision.revision.desc())
        .limit(1)
    )
    if terms is None:
        raise AuthError("directory_incomplete", "Package details are unavailable.", 503)
    return terms


def preview(
    session,
    principal,
    body,
    *,
    client_id=None,
    retained_trainer=None,
    retained_slots=None,
    include_trainer_names=False,
):
    if client_id is None:
        require_client_management(session, principal)
        require_admin_access(session, principal, "clientCreation")
    require_package_management(session, principal)
    require_admin_access(session, principal, "clientPackages")
    require_future_start(session, body.startDate)
    terms = package_terms(session, body)
    try:
        # A weekly match can start up to six days after the requested date.
        # Include the shifted final day when reading competing bookings.
        earliest_end = body.startDate + timedelta(days=terms.validity_days - 1)
        weeks = (terms.total_sessions + body.sessionsPerWeek - 1) // body.sessionsPerWeek
        horizon = min((date.max - body.startDate).days, weeks * 7 - 1)
        end = min(
            body.startDate + timedelta(days=horizon),
            earliest_end + timedelta(days=min(6, (date.max - earliest_end).days)),
        )
    except OverflowError:
        raise AuthError(
            "invalid_request", "The package exceeds the supported calendar.", 422
        ) from None
    query = select(Trainer).where(Trainer.status == "active").order_by(Trainer.name, Trainer.id)
    if principal.role == "trainer":
        query = query.where(Trainer.id == principal.trainer_id)
    trainers = bounded(session, query.with_for_update(read=True))
    ids = [t.id for t in trainers]
    availability, occupied = defaultdict(list), defaultdict(list)
    client_occupied = []
    for slot in bounded(
        session,
        select(TrainerAvailability).where(TrainerAvailability.trainer_id.in_(ids)),
        MAX_RECORDS * 100,
    ):
        window = intersect(slot.weekday, slot.starts_at, slot.ends_at)
        if window:
            availability[slot.trainer_id].append(WeeklySlot(slot.weekday, *window))
    for booking in bounded(
        session,
        select(TrainingSession)
        .join(PackagePurchase, TrainingSession.purchase_id == PackagePurchase.id)
        .join(Client, TrainingSession.client_id == Client.id)
        .where(
            or_(
                TrainingSession.trainer_id.in_(ids),
                TrainingSession.client_id == client_id if client_id else False,
            ),
            TrainingSession.training_date.between(body.startDate, end),
            occupied_booking_clause(),
        ),
        MAX_RECORDS * 365,
    ):
        interval = DatedSlot(
            booking.training_date,
            WeeklySlot(booking.training_date.weekday(), booking.starts_at, booking.ends_at),
        )
        if booking.client_id == client_id:
            client_occupied.append(interval)
        else:
            occupied[booking.trainer_id].append(interval)
    preferences = [slot for block in body.clientPreferences for slot in block.slots()]
    matches = []

    for trainer in trainers:
        hours = availability[trainer.id]
        choices = None
        try:
            occupied_dates = [*occupied[trainer.id], *client_occupied]
            if retained_slots is not None and trainer.id == retained_trainer:
                # An existing cadence is either still valid exactly or unavailable. Never
                # silently replace it with another time from a wider preference window.
                schedule = retained_slots
                if len(schedule) != body.sessionsPerWeek or any(
                    not covered(slot, hours) or not covered(slot, preferences) for slot in schedule
                ):
                    schedule = []
                if schedule:
                    try:
                        dates = generated_dates(
                            body.startDate, terms.total_sessions, terms.validity_days, schedule
                        )
                        if any(overlaps(booking, occupied_dates) for booking in dates):
                            schedule = []
                    except CadenceUnavailable:
                        schedule = []
            else:
                candidates = matching_windows(
                    body.startDate,
                    terms.total_sessions,
                    terms.validity_days,
                    body.sessionsPerWeek,
                    preferences,
                    hours,
                    occupied_dates,
                    body.sessionMinutes,
                )
                first = next(candidates, [])
                schedule = default_schedule(first, body.sessionMinutes)
                if first and body.includeWindows:
                    choices = [[displayed(s) for s in group] for group in [first, *candidates]]
        except ValueError:
            raise AuthError("invalid_request", "Review the package schedule.", 422) from None
        if schedule:
            matches.append(
                TrainerMatch(
                    trainerId=trainer.id,
                    trainerVersion=trainer.version,
                    trainerName=trainer.name if include_trainer_names else None,
                    matches=sum(
                        any(shared_windows(block.slots(), hours, body.sessionMinutes))
                        or any(covered(slot, block.slots()) for slot in schedule)
                        for block in body.clientPreferences
                    ),
                    total=len(body.clientPreferences),
                    schedule=[displayed(s) for s in schedule],
                    windows=choices,
                )
            )
    # Stable sorting keeps database name/id order within the same coverage score.
    return MatchResult(matches=sorted(matches, key=lambda item: -item.matches))
