"""Reviewed plan replacement retains item identities, history and original retry receipts."""

import hashlib
import json
from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import Field, StrictStr, model_validator
from sqlalchemy import exists, func, select

from app.api import session_reads
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.directory import MAX_RECORDS, bounded
from app.api.locked_updates import apply_columns
from app.api.notice_delivery import copy_for, slot_text
from app.api.request_cancellation import DECISION_LOCK as PLAN_LOCK
from app.api.schemas import Contract
from app.api.session_mutation_journal import remember_locked
from app.api.session_read_schemas import SessionPlanRead
from app.api.session_receipts import session_receipt
from app.api.transaction_locks import transaction_lock
from app.api.validation import valid_text
from app.auth.errors import AuthError
from app.authorization import conflict, session_aggregate, session_scope, unavailable
from app.models.api import SessionPlanReceipt
from app.models.communications import Message, SessionEvent
from app.models.people import Client, Trainer
from app.models.session_signoffs import SessionSignoff
from app.models.training import (
    Acknowledgement,
    CreditDebit,
    Exercise,
    ExercisePlanDetail,
    ExercisePlanItem,
    TrainingSession,
)


class PlanDetail(Contract):
    id: StrictStr = Field(min_length=1, max_length=200)
    value: StrictStr = Field(min_length=1, max_length=10000)


class PlanItem(Contract):
    id: StrictStr = Field(min_length=1, max_length=200)
    name: StrictStr = Field(min_length=1, max_length=200)
    weight: StrictStr = Field(max_length=100)
    reps: StrictStr = Field(max_length=100)
    rounds: StrictStr = Field(max_length=100)
    rest: StrictStr = Field(max_length=100)
    customDetails: list[PlanDetail] = Field(max_length=100)

    @model_validator(mode="after")
    def valid_details(self):
        if not valid_text(self.name, 200, required=True) or not valid_text(
            self.id, 200, required=True
        ):
            raise ValueError("Every exercise needs a name and identity")
        if not all(
            valid_text(value, 100) for value in (self.weight, self.reps, self.rounds, self.rest)
        ):
            raise ValueError("Check the exercise prescription")
        if len({d.id for d in self.customDetails}) != len(self.customDetails):
            raise ValueError("Every exercise needs distinct detail identities")
        for detail in self.customDetails:
            if not valid_text(detail.id, 200, required=True) or not valid_text(
                detail.value, 10000, required=True, multiline=True
            ):
                raise ValueError("Details need an identity and text")
        return self


class SavePlan(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")
    items: list[PlanItem] = Field(min_length=0, max_length=2000)

    @model_validator(mode="after")
    def distinct_items(self):
        if len({p.id for p in self.items}) != len(self.items):
            raise ValueError("Exercise identities must be distinct")
        return self


class PlanReview(Contract):
    exerciseChoices: dict[str, Literal["active", "inactive", "custom"]] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    sessionId: UUID
    version: int
    expected: str
    items: list[SessionPlanRead]


class PlanSaved(Contract):
    sessionId: UUID
    version: int
    items: list[SessionPlanRead]
    savedAt: datetime


def has_signed_evidence(session, identity):
    return session.scalar(
        select(
            exists().where(Acknowledgement.session_id == identity)
            | exists().where(SessionSignoff.session_id == identity)
        )
    )


def inspect(session, principal, identity, *, write=True, include_items=True):
    """Bind aggregate/item versions; write reviews require current authority and finality checks."""
    booking, client, purchase = session_aggregate(session, principal, identity, write=write)
    if write and session.scalar(
        select(
            exists().where(Acknowledgement.session_id == identity)
            | exists().where(CreditDebit.session_id == identity)
        )
    ):
        raise AuthError("plan_final", "Acknowledged session plans cannot change.", 409)
    rows = bounded(
        session,
        select(ExercisePlanItem)
        .where(ExercisePlanItem.session_id == identity, ExercisePlanItem.retired_at.is_(None))
        .order_by(ExercisePlanItem.id)
        .with_for_update(),
    )
    details = (
        bounded(
            session,
            select(ExercisePlanDetail)
            .where(ExercisePlanDetail.plan_item_id.in_([row.id for row in rows]))
            .order_by(ExercisePlanDetail.id)
            .with_for_update(),
            MAX_RECORDS * 100,
        )
        if rows
        else []
    )
    # Signed history still verifies its immutable evidence before projection.
    if not write and has_signed_evidence(session, identity):
        items = session_reads.detail(session, principal, identity).exercisePlan
    elif not include_items:
        # Recording reviews bind the same plan versions but expose only one asset.
        items = []
    else:
        by_item = {}
        for detail in sorted(details, key=lambda d: (d.position, d.id)):
            by_item.setdefault(detail.plan_item_id, []).append(
                {"id": detail.detail_key, "value": detail.value}
            )
        items = session_reads.project_plan(
            sorted(rows, key=lambda row: (row.position, row.id)),
            by_item,
            session_reads.attached_videos(session, [identity], rows)[identity],
        )
    evidence = [
        [str(booking.id), booking.version, str(booking.trainer_id)],
        [str(client.id), client.version],
        [str(purchase.id), purchase.version],
        [[str(p.id), p.version] for p in rows],
        [[str(d.id), d.version] for d in details],
    ]
    expected = hashlib.sha256(json.dumps(evidence).encode()).hexdigest()
    return (
        PlanReview(sessionId=identity, version=booking.version, expected=expected, items=items),
        booking,
        rows,
        details,
    )


def review(session, principal, identity, *, include_catalogue=False):
    viewed = inspect(session, principal, identity)[0]
    if include_catalogue:
        names = {item.name for item in viewed.items}
        known = (
            dict(
                session.execute(
                    select(Exercise.name, Exercise.status).where(Exercise.name.in_(names))
                ).all()
            )
            if names
            else {}
        )
        viewed.exerciseChoices = {name: known.get(name, "custom") for name in names}
    return viewed


def receipt(session, principal, key):
    transaction_lock(session, PLAN_LOCK)
    return session_receipt(session, principal, key, SessionPlanReceipt)


@supervised_recovery("session.plan", "session.copy_plan")
def reconcile(session, principal, key):
    saved = receipt(session, principal, key)
    if saved is None:
        raise unavailable()
    return decode_saved(saved.result)


@supervised("sessionContent", "session.plan", SavePlan, receipt=receipt, target="identity")
def save(session, principal, identity, key, body):
    """Retire removals; never move results or media to newly inserted plan identities."""
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"session": str(identity), **body.model_dump(mode="json")}, sort_keys=True
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "This key belongs to another plan.", 409)
        return PlanSaved.model_validate(saved.result)
    viewed, booking, rows, details = inspect(session, principal, identity)
    if viewed.expected != body.expected:
        raise conflict()
    # Previous Plan copies trusted, reviewed text. Ordinary edits can carry the
    # same legacy value only on its original exercise and detail identity.
    originals = {
        (str(item.id), detail.id): detail.value
        for item in viewed.items
        for detail in item.customDetails
    }
    for item in body.items:
        for detail in item.customDetails:
            if originals.get((item.id, detail.id)) != detail.value and not valid_text(
                detail.value, 10000, required=True
            ):
                raise AuthError("invalid_detail", "Enter each new detail on one line.", 422)
    if not body.items and not rows:
        raise AuthError("empty_plan", "Add at least one exercise before saving.", 422)
    return apply_plan(
        session, principal, identity, key, digest, body, viewed, booking, rows, details
    )


def apply_plan(
    session, principal, identity, key, digest, body, viewed, booking, rows, details, *, source=None
):
    """Shared atomic replacement preserves old item ownership for ordinary saves and copies."""
    active = {str(p.id): p for p in rows if p.retired_at is None}
    for item in body.items:
        if item.id not in active and not item.id.startswith("draft-"):
            raise unavailable()
    now = session.scalar(select(func.clock_timestamp()))
    remember_locked(session, [booking, *rows, *details])
    retained = {p.id for p in body.items}
    for row in active.values():
        if str(row.id) not in retained:
            row.retired_at, row.position = now, None
    # Flush new parents together before detail foreign keys, retaining the
    # original version transition when training fields are populated.
    created = {
        item.id: ExercisePlanItem(session_id=identity, position=pos, name=item.name.strip())
        for pos, item in enumerate(body.items, 1)
        if item.id not in active
    }
    if created:
        session.add_all(created.values())
        session.flush()
    by_item = {}
    for detail in details:
        by_item.setdefault(detail.plan_item_id, {})[detail.detail_key] = detail
    fields = (
        ExercisePlanItem.position,
        ExercisePlanItem.name,
        ExercisePlanItem.weight,
        ExercisePlanItem.reps,
        ExercisePlanItem.rounds,
        ExercisePlanItem.rest,
        ExercisePlanItem.notes,
    )
    replacements = {}
    saved_rows = []
    saved_details = {}
    for position, item in enumerate(body.items, 1):
        row = active.get(item.id) or created[item.id]
        saved_rows.append(row)
        # Legacy notes become an editable detail. Advance only changed parents.
        values = (
            position,
            item.name.strip(),
            item.weight.strip(),
            item.reps.strip(),
            item.rounds.strip(),
            item.rest.strip(),
            "",
        )
        if values != tuple(getattr(row, f.key) for f in fields):
            replacements[row] = values
        current = by_item.get(row.id, {})
        wanted = {d.id for d in item.customDetails}
        for detail in current.values():
            if detail.detail_key not in wanted:
                session.delete(detail)
        for index, detail in enumerate(item.customDetails, 1):
            # Keep reviewed legacy line breaks, including those at either edge.
            value = (
                detail.value
                if any(char in detail.value for char in "\r\n\t")
                else detail.value.strip()
            )
            target = current.get(detail.id)
            if target is None:
                target = ExercisePlanDetail(
                    plan_item_id=row.id,
                    detail_key=detail.id,
                    position=index,
                    value=value,
                )
                session.add(target)
            target.position, target.value = index, value
            saved_details.setdefault(row.id, []).append(
                {"id": target.detail_key, "value": target.value}
            )
    apply_columns(
        session, ExercisePlanItem, replacements, [(field, field.type) for field in fields]
    )
    if source is not None:
        booking.copied_from_session_id = source.sessionId
    elif not body.items:
        booking.copied_from_session_id = None
    booking.status = "planned" if body.items else "scheduled"
    booking.version += 1
    session.add(
        SessionEvent(
            session_id=identity,
            session_version=viewed.version,
            kind="exercise_plan",
            note=f"{len(body.items)} exercises saved.",
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    session.flush()
    result = PlanSaved(
        sessionId=identity,
        version=booking.version,
        savedAt=now,
        items=session_reads.project_plan(
            saved_rows,
            saved_details,
            session_reads.attached_videos(session, [identity], saved_rows)[identity],
        ),
    )

    def comparable(items):
        return [item.model_dump(exclude={"version", "videoAttached"}) for item in items]

    if comparable(result.items) != comparable(viewed.items):
        notify_plan(session, principal, booking, viewed.items, result.items, source)
    if source is not None:
        result = PlanCopied(**result.model_dump(), copiedFromSessionId=source.sessionId)
    session.add(
        SessionPlanReceipt(
            request_key=key,
            request_sha256=digest,
            session_id=identity,
            previous=(
                viewed.model_dump(mode="json")
                if source is None
                else {
                    "target": viewed.model_dump(mode="json"),
                    "source": source.model_dump(mode="json"),
                }
            ),
            result=result.model_dump(mode="json"),
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
    )
    return result


def notify_plan(session, principal, booking, before, after, source):
    row = session.execute(
        select(Trainer.user_id, Client.name)
        .join_from(Trainer, Client, Client.id == booking.client_id)
        .where(Trainer.id == booking.trainer_id, Trainer.status == "active")
    ).one_or_none()
    if not row or not row.user_id:
        return
    action = "cleared" if not after else "copied" if source else "updated" if before else "created"
    old = {item.id: item for item in before}
    lines = [slot_text(booking), f"{len(before)} → {len(after)} exercises"]
    for item in after:
        previous = old.pop(item.id, None)
        if not previous:
            lines.append(f"Added · {item.name}")
            continue
        for field in ("name", "weight", "reps", "rounds", "rest"):
            a, b = getattr(previous, field), getattr(item, field)
            if a != b:
                lines.append(f"{item.name} · {field} · {a or '—'} → {b or '—'}")
        if previous.customDetails != item.customDetails:
            lines.append(f"{item.name} · Details changed")
    lines.extend(f"Removed · {item.name}" for item in old.values())
    if len(lines) == 2:
        lines.append("Exercise order changed")
    lines.append(f"Updated by {principal.name}")
    notice = Message(
        kind="session_plan",
        title=f"Exercise plan {action} · {row.name}",
        body="\n".join(lines),
        client_id=booking.client_id,
        session_id=booking.id,
        trainer_id=booking.trainer_id,
        actor_id=principal.user_id,
        actor_name=principal.name,
    )
    session.add(notice)
    session.flush()
    session.add(copy_for(notice, row.user_id))


class PreviousSource(PlanReview):
    date: date
    startsAt: time


class PreviousPlan(Contract):
    target: PlanReview
    source: PreviousSource | None


class CopyPlan(Contract):
    expected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")
    sourceId: UUID
    sourceExpected: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")


class PlanCopied(PlanSaved):
    copiedFromSessionId: UUID


def decode_saved(result):
    model = PlanCopied if "copiedFromSessionId" in result else PlanSaved
    return model.model_validate(result)


def previous(session, principal, identity, *, write=False):
    """Select only readable nonempty plans on earlier days; same-day sessions never qualify."""
    return previous_context(session, principal, identity, write=write)[0]


def previous_context(session, principal, identity, *, write):
    context = inspect(session, principal, identity, write=write)
    target, booking, _, _ = context
    if not principal.manages_operations and booking.trainer_id != principal.trainer_id:
        raise unavailable()
    source = None
    if booking.schedule_state != "open":
        source = session.scalar(
            select(TrainingSession)
            .where(
                TrainingSession.client_id == booking.client_id,
                TrainingSession.training_date < booking.training_date,
                TrainingSession.schedule_state != "open",
                session_scope(principal),
                exists().where(
                    ExercisePlanItem.session_id == TrainingSession.id,
                    ExercisePlanItem.retired_at.is_(None),
                ),
            )
            .order_by(
                TrainingSession.training_date.desc(),
                TrainingSession.starts_at.desc(),
                TrainingSession.id.desc(),
            )
            .limit(1)
        )
    projected = None
    if source is not None:
        viewed = inspect(session, principal, source.id, write=False)[0]
        projected = PreviousSource(
            **viewed.model_dump(), date=source.training_date, startsAt=source.starts_at
        )
    return PreviousPlan(target=target, source=projected), context


@supervised("sessionContent", "session.copy_plan", CopyPlan, receipt=receipt, target="identity")
def copy_previous(session, principal, identity, key, body):
    """Confirm both reviewed plans and latest-source selection before replacing the target."""
    saved = receipt(session, principal, key)
    digest = hashlib.sha256(
        json.dumps(
            {"session": str(identity), "copy": True, **body.model_dump(mode="json")}, sort_keys=True
        ).encode()
    ).hexdigest()
    if saved:
        if saved.request_sha256 != digest:
            raise AuthError("idempotency_conflict", "This key belongs to another plan.", 409)
        return PlanCopied.model_validate(saved.result)
    preview, context = previous_context(session, principal, identity, write=True)
    source = preview.source
    if (
        preview.target.expected != body.expected
        or source is None
        or source.sessionId != body.sourceId
        or source.expected != body.sourceExpected
    ):
        raise conflict()
    viewed, booking, rows, details = context
    # New target identities intentionally exclude source media ownership and results.
    items = [
        PlanItem(
            id=f"draft-copy-{index}",
            name=p.name,
            weight=p.weight,
            reps=p.reps,
            rounds=p.rounds,
            rest=p.rest,
            customDetails=[d.model_dump() for d in p.customDetails],
        )
        for index, p in enumerate(source.items)
    ]
    return apply_plan(
        session,
        principal,
        identity,
        key,
        digest,
        SavePlan(expected=body.expected, items=items),
        viewed,
        booking,
        rows,
        details,
        source=source,
    )
