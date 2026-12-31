"""Persisted calendars and individual session evidence with minimal cover context."""

import hashlib
import json
from datetime import UTC, datetime, timedelta

from sqlalchemy import false, func, select

from app.api.directory import MAX_RECORDS, awaiting_first_sign_in, bounded
from app.api.intake import client_pending
from app.api.renewal_policy import packages_exhausted
from app.api.session_outcomes import content_digest
from app.api.session_read_schemas import (
    CalendarSession,
    SessionAcknowledgementRead,
    SessionActorRead,
    SessionCalendar,
    SessionClientLabel,
    SessionDetailRead,
    SessionPlanRead,
    SessionPurchaseLabel,
    SessionResultRead,
    SessionTrainerLabel,
)
from app.api.session_signoffs import project as project_signoff
from app.auth.errors import AuthError
from app.authorization import (
    session_aggregate,
    session_scope,
    session_write_actor,
    session_write_state,
    unavailable,
)
from app.models.media import MediaAsset
from app.models.people import Client, Trainer
from app.models.session_signoffs import SessionSignoff
from app.models.training import (
    Acknowledgement,
    CreditDebit,
    ExercisePlanDetail,
    ExercisePlanItem,
    ExerciseResult,
    PackagePurchase,
    TrainingSession,
)
from app.persistence import signature_evidence
from app.schedule_time import format_end

MAX_SESSIONS = MAX_RECORDS * 365


def row(booking, principal):
    return CalendarSession(
        readAccess="operations"
        if principal.manages_operations
        else "assigned"
        if booking.trainer_id == principal.trainer_id
        else "historical",
        id=booking.id,
        version=booking.version,
        clientId=booking.client_id,
        purchaseId=booking.purchase_id,
        trainerId=booking.trainer_id,
        scheduleState=booking.schedule_state,
        sessionNumber=booking.session_number,
        date=booking.training_date,
        startsAt=booking.starts_at.strftime("%H:%M") if booking.starts_at else None,
        endsAt=format_end(booking.ends_at) if booking.ends_at else None,
        status=booking.status,
    )


def purchase_label(purchase, used):
    return SessionPurchaseLabel(
        id=purchase.id,
        clientId=purchase.client_id,
        trainerId=purchase.trainer_id,
        name=purchase.name,
        status=purchase.status,
        stage=purchase.stage,
        total=purchase.total_sessions,
        used=used,
        validityDays=purchase.validity_days,
        startDate=purchase.start_date,
        endDate=purchase.end_date,
    )


def calendar(session, principal, *, start=None, end=None, ids=None):
    capacity = len(ids) if ids is not None else MAX_RECORDS if start is not None else MAX_SESSIONS
    rows = calendar_rows(session, principal, start, end, ids, capacity)
    return project_calendar(principal, rows)


def initial_weeks(session, principal, start):
    # One range scan. Keep per-week capacity, ordering and label visibility independent.
    rows = calendar_rows(
        session, principal, start, start + timedelta(days=27), None, 4 * MAX_RECORDS
    )
    weeks = [[] for _ in range(4)]
    for item in rows:
        week = weeks[(item[0].training_date - start).days // 7]
        if len(week) >= MAX_RECORDS:
            raise AuthError(
                "calendar_capacity", "The calendar could not be loaded completely.", 503
            )
        week.append(item)
    return [project_calendar(principal, week) for week in weeks]


def trainer_pending():
    return (Trainer.status == "active") & (Trainer.awaiting_availability | awaiting_first_sign_in())


def calendar_rows(session, principal, start, end, ids, capacity, *, prepare=False):
    # One SQL statement observes session and label identities together. Never fetch
    # profiles or contacts merely because a Trainer covers a session for that client.
    used_count = (
        select(func.count())
        .select_from(CreditDebit)
        .where(CreditDebit.purchase_id == PackagePurchase.id)
        .correlate(PackagePurchase)
        .scalar_subquery()
    )
    result = session.execute(
        select(
            TrainingSession,
            Client,
            Trainer,
            PackagePurchase,
            used_count,
            packages_exhausted(),
            client_pending(),
            (trainer_pending() if prepare else false()).label("trainer_pending"),
        )
        .join(Client, TrainingSession.client_id == Client.id)
        .outerjoin(Trainer, TrainingSession.trainer_id == Trainer.id)
        .join(PackagePurchase, TrainingSession.purchase_id == PackagePurchase.id)
        .where(
            TrainingSession.id.in_(
                select(TrainingSession.id).where(session_scope(principal)).correlate(None)
            )
        )
        .where(
            True if ids is None else TrainingSession.id.in_(ids),
            True if start is None else TrainingSession.training_date >= start,
            True if end is None else TrainingSession.training_date <= end,
        )
        .order_by(TrainingSession.id)
        .limit(capacity + 1)
    ).all()
    if len(result) > capacity:
        raise AuthError("calendar_capacity", "The calendar could not be loaded completely.", 503)
    if ids is not None:
        positions = {identity: index for index, identity in enumerate(ids)}
        result.sort(key=lambda value: positions[value[0].id])
    return result


def client_label(client, exhausted, pending):
    return SessionClientLabel.model_validate(client).model_copy(
        update={"inactiveFromPackages": exhausted, "intakePending": pending}
    )


def project_calendar(principal, result):
    clients, trainers, purchases, used = {}, {}, {}, {}
    for _, client, trainer, purchase, count, exhausted, pending, _ in result:
        clients[client.id] = client_label(client, exhausted, pending)
        if trainer is not None:
            trainers[trainer.id] = trainer
        purchases[purchase.id] = purchase
        used[purchase.id] = count
    return SessionCalendar(
        viewerId=principal.user_id,
        sessions=[row(booking, principal) for booking, *_ in result],
        clients=list(clients.values()),
        trainers=[SessionTrainerLabel.model_validate(t) for t in trainers.values()],
        purchases=[purchase_label(p, used.get(p.id, 0)) for p in purchases.values()],
    )


def trainer_label(trainer, pending):
    return SessionTrainerLabel.model_validate(trainer).model_copy(
        update={"onboardingPending": pending}
    )


def detail(session, principal, identity, *, for_share=False):
    booking, client, purchase = session_aggregate(session, principal, identity)
    if (
        for_share
        and not principal.manages_operations
        and not (
            session_write_actor(principal, booking, purchase, allow_final_notes=True)
            and session_write_state(booking, client, purchase, allow_final_notes=True)
        )
    ):
        raise unavailable()
    trainer = None
    if booking.trainer_id is not None:
        trainer, pending = session.execute(
            select(Trainer, trainer_pending()).where(Trainer.id == booking.trainer_id)
        ).one()
        trainer = trainer_label(trainer, pending)
    return project_details(session, principal, [(booking, client, trainer, purchase)])[0]


def project_details(session, principal, records, *, usage=None):
    """Materialize children by session ID after the caller has locked and scoped the parents."""
    if not records:
        return []
    ids = [row[0].id for row in records]

    def groups(model, statement, maximum=MAX_RECORDS):
        rows = {key: [] for key in ids}
        for entry in bounded(
            session, statement.where(model.session_id.in_(ids)), maximum * len(ids)
        ):
            group = rows[entry.session_id]
            group.append(entry)
            if len(group) > maximum:
                raise AuthError(
                    "directory_capacity", "The directory could not be loaded completely.", 503
                )
        return rows

    plans = groups(
        ExercisePlanItem,
        select(ExercisePlanItem)
        .where(ExercisePlanItem.retired_at.is_(None))
        .order_by(ExercisePlanItem.position, ExercisePlanItem.id),
    )
    active = {item.id: item.session_id for group in plans.values() for item in group}
    detail_rows = {}
    if active:
        details = bounded(
            session,
            select(ExercisePlanDetail)
            .where(ExercisePlanDetail.plan_item_id.in_(active.keys()))
            .order_by(ExercisePlanDetail.position, ExercisePlanDetail.id),
            MAX_RECORDS * 100 * len(ids),
        )
        counts = dict.fromkeys(ids, 0)
        for entry in details:
            key = active[entry.plan_item_id]
            counts[key] += 1
            if counts[key] > MAX_RECORDS * 100:
                raise AuthError(
                    "directory_capacity", "The directory could not be loaded completely.", 503
                )
            detail_rows.setdefault(entry.plan_item_id, []).append(
                {"id": entry.detail_key, "value": entry.value}
            )
    results = groups(
        ExerciseResult,
        select(ExerciseResult)
        .where(ExerciseResult.retired_at.is_(None))
        .order_by(ExerciseResult.id),
    )
    referenced = {
        key: {r.plan_item_id for r in group if r.plan_item_id} for key, group in results.items()
    }
    retired = {key: [] for key in ids}
    missing = set().union(*referenced.values()).difference(active)
    if missing:
        for key, item in session.execute(
            select(ExercisePlanItem.session_id, ExercisePlanItem.id)
            .where(
                ExercisePlanItem.session_id.in_(ids),
                ExercisePlanItem.retired_at.is_not(None),
                ExercisePlanItem.id.in_(missing),
            )
            .order_by(ExercisePlanItem.id)
        ):
            if item in referenced[key]:
                retired[key].append(item)
    acknowledgements = groups(
        Acknowledgement, select(Acknowledgement).order_by(Acknowledgement.sequence), 2
    )
    signoffs = groups(
        SessionSignoff,
        select(SessionSignoff).order_by(SessionSignoff.created_at, SessionSignoff.id),
    )
    # Only unfinished sessions with evidence need historical versions. Retired
    # rows do not consume the active directory limit or expose retired values.
    pending = {key for key in ids if signoffs[key] and not acknowledgements[key]}
    if pending:

        def versions(model, active_rows):
            rows = {key: list(active_rows[key]) for key in pending}
            for entry in session.execute(
                select(model.session_id, model.id, model.version).where(
                    model.session_id.in_(pending), model.retired_at.is_not(None)
                )
            ):
                rows[entry.session_id].append(entry)
            return rows

        plan_versions = versions(ExercisePlanItem, plans)
        result_versions = versions(ExerciseResult, results)
        for booking, client, _, purchase in records:
            key = booking.id
            if key in pending:
                digest = content_digest(
                    booking, client, purchase, plan_versions[key], result_versions[key]
                )
                signoffs[key] = [
                    entry
                    for entry in signoffs[key]
                    if entry.content_sha256 == digest and entry.trainer_id == booking.trainer_id
                ]
    videos = attached_videos(session, ids, active)
    if usage is None:
        used = (
            select(func.count(CreditDebit.id))
            .where(CreditDebit.purchase_id == PackagePurchase.id)
            .correlate(PackagePurchase)
            .scalar_subquery()
        )
        usage = {
            key: (count, exhausted, pending)
            for key, count, exhausted, pending in session.execute(
                select(PackagePurchase.id, used, packages_exhausted(), client_pending())
                .join_from(PackagePurchase, Client, PackagePurchase.client_id == Client.id)
                .where(PackagePurchase.id.in_({row[3].id for row in records}))
            )
        }
    return [
        project_detail(
            principal,
            booking,
            client,
            trainer,
            purchase,
            usage[purchase.id][0],
            plans[booking.id],
            detail_rows,
            results[booking.id],
            retired[booking.id],
            acknowledgements[booking.id],
            signoffs[booking.id],
            videos[booking.id],
            usage[purchase.id][1],
            usage[purchase.id][2],
        )
        for booking, client, trainer, purchase in records
    ]


def project_detail(
    principal,
    booking,
    client,
    trainer,
    purchase,
    used,
    plan,
    detail_rows,
    results,
    retired_ids,
    acknowledgements,
    signoffs,
    videos,
    exhausted,
    pending,
):
    history = []
    for entry in acknowledgements:
        signature = None
        if entry.signature is not None:
            if hashlib.sha256(entry.signature).hexdigest() != entry.signature_sha256:
                raise AuthError(
                    "session_evidence", "The session evidence could not be verified.", 503
                )
            try:
                signature = json.loads(entry.signature)
                signature_evidence(signature)
            except (ValueError, TypeError, UnicodeDecodeError) as error:
                raise AuthError(
                    "session_evidence", "The session evidence could not be verified.", 503
                ) from error
        history.append(
            SessionAcknowledgementRead(
                id=entry.id,
                sequence=entry.sequence,
                method=entry.method,
                signerName=entry.signer_name,
                signature=signature,
                note=entry.note,
                recordedAt=entry.created_at,
                recordedBy=SessionActorRead(id=entry.actor_id, name=entry.actor_name),
            )
        )
    return SessionDetailRead(
        session=row(booking, principal),
        client=client_label(client, exhausted, pending),
        trainer=trainer,
        purchase=purchase_label(purchase, used),
        exercisePlan=project_plan(plan, detail_rows, videos),
        retiredPlanItemIds=retired_ids,
        exerciseResults=[
            SessionResultRead(
                id=r.id,
                planItemId=r.plan_item_id,
                name=r.name,
                loadKg=float(r.load_kg),
                reps=r.reps,
                sets=r.sets,
            )
            for r in results
        ],
        acknowledgementHistory=history,
        signoffHistory=[project_signoff(entry) for entry in signoffs],
        trainerComments=booking.trainer_comments,
        clientSummary=booking.client_summary,
        whatsappOpenedAt=booking.whatsapp_opened_at,
        whatsappOpenCount=booking.whatsapp_open_count,
    )


def attached_videos(session, ids, active):
    videos = {key: set() for key in ids}
    if active:
        for key, item in session.execute(
            select(MediaAsset.session_id, MediaAsset.original_plan_item_id).where(
                MediaAsset.session_id.in_(ids),
                MediaAsset.purpose == "session_video",
                MediaAsset.status == "ready",
                MediaAsset.expires_at > datetime.now(UTC),
            )
        ):
            videos[key].add(item)
    return videos


def project_plan(plan, detail_rows, videos):
    return [
        SessionPlanRead(
            id=p.id,
            version=p.version,
            name=p.name,
            weight=p.weight,
            reps=p.reps,
            rounds=p.rounds,
            rest=p.rest,
            notes=p.notes,
            customDetails=detail_rows.get(p.id, [])
            or ([{"id": f"{p.id}/notes", "value": p.notes}] if p.notes else []),
            videoAttached=p.id in videos,
        )
        for p in plan
    ]
