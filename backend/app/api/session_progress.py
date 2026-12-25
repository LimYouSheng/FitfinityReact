"""Derive client charts from scoped, signed, persisted measured outcomes."""

import hashlib
from datetime import date
from uuid import UUID

from pydantic import Field
from sqlalchemy import exists, func, select

from app.api.schemas import Contract
from app.authorization import (
    active_cover,
    can_coach_client,
    conflict,
    profile_reader,
    session_scope,
    unavailable,
)
from app.models.people import Client
from app.models.training import Acknowledgement, ExerciseResult, TrainingSession

PAGE_SIZE = 2000


class ProgressPoint(Contract):
    id: UUID
    sessionId: UUID
    packageId: UUID
    date: date
    load: float
    reps: int
    sets: int


class ProgressExercise(Contract):
    id: UUID
    name: str
    points: list[ProgressPoint]


class ProgressWindow(Contract):
    page: int
    total: int
    packageTotal: int
    revision: str


class ClientProgress(Contract):
    clientId: UUID
    exercises: list[ProgressExercise]
    completedByPackage: dict[UUID, int] | None = Field(default=None, exclude_if=lambda v: v is None)
    window: ProgressWindow | None = Field(default=None, exclude_if=lambda v: v is None)


def read(session, principal, identity, *, include_counts=False, page=1):
    """Allow progress viewing during cover without granting report sharing."""
    profile_reader(session, principal, identity)
    return read_authorized(
        session, principal, [identity], include_counts=include_counts, page=page
    )[identity]


def for_client(session, principal, client, purchase_id):
    """Review all measurements for one authorized purchase, including later pages."""
    if not can_coach_client(session, principal, client.id):
        raise unavailable()
    return read_authorized(
        session, principal, [client.id], include_counts=False, purchase_id=purchase_id
    )[client.id]


def read_authorized(
    session, principal, client_ids, *, include_counts, page=1, prepare=False, purchase_id=None
):
    """Defer large histories independently without crowding other clients out of the roster."""
    if not client_ids:
        return {}
    visible = session_scope(principal)
    if purchase_id is None and not principal.manages_operations:
        visible = visible | TrainingSession.client_id.in_(
            select(Client.id).where(Client.id.in_(client_ids), active_cover(principal))
        )
    completed = (
        TrainingSession.client_id.in_(client_ids),
        TrainingSession.status == "completed",
        visible,
    )
    counts = {key: {} for key in client_ids}
    if include_counts:
        for key, purchase, count in session.execute(
            select(
                TrainingSession.client_id,
                TrainingSession.purchase_id,
                func.count(TrainingSession.id),
            )
            .where(*completed)
            .group_by(TrainingSession.client_id, TrainingSession.purchase_id)
            .order_by(TrainingSession.client_id, TrainingSession.purchase_id)
        ):
            counts[key][purchase] = count

    order = (
        TrainingSession.training_date,
        TrainingSession.starts_at,
        TrainingSession.id,
        ExerciseResult.id,
    )
    statement = (
        select(
            ExerciseResult.id,
            ExerciseResult.session_id,
            ExerciseResult.version,
            ExerciseResult.name,
            ExerciseResult.load_kg,
            ExerciseResult.reps,
            ExerciseResult.sets,
            TrainingSession.client_id,
            TrainingSession.purchase_id,
            TrainingSession.training_date,
            TrainingSession.version.label("session_version"),
        )
        .join(TrainingSession, ExerciseResult.session_id == TrainingSession.id)
        .where(
            *completed,
            TrainingSession.training_date.is_not(None),
            ExerciseResult.retired_at.is_(None),
            exists().where(
                Acknowledgement.session_id == TrainingSession.id,
                Acknowledgement.method == "signature",
            ),
        )
    )
    if prepare:
        ranked = statement.add_columns(
            func.row_number()
            .over(partition_by=TrainingSession.client_id, order_by=order)
            .label("n")
        ).subquery()
        limited = select(ranked).where(ranked.c.n <= PAGE_SIZE + 1).order_by(ranked.c.n)
        by_client = {key: [] for key in client_ids}
        for row in session.execute(limited):
            by_client[row.client_id].append(row)
        return {
            key: project(key, group, counts[key] if include_counts else None)
            for key, group in by_client.items()
            if max(len(group), len(counts[key])) <= PAGE_SIZE
        }

    # Only a profile or report read reaches this path. Stream in order to keep
    # case-folded exercise identities stable and bind each page to the same set.
    (identity,) = client_ids
    if purchase_id is not None:
        statement = statement.where(TrainingSession.purchase_id == purchase_id)
    rows = session.execute(statement.order_by(*order).execution_options(yield_per=PAGE_SIZE))
    return {
        identity: project(
            identity,
            rows,
            counts[identity] if include_counts else None,
            page=None if purchase_id is not None else page,
        )
    }


def project(identity, rows, counts, *, page=1):
    """Bind page membership, chronological ordering, corrections and completion counts."""
    start = (page - 1) * PAGE_SIZE if page else 0
    groups = {}
    revision = hashlib.sha256()
    total = 0
    for total, row in enumerate(rows, 1):
        key = row.name.casefold()
        if key not in groups:
            groups[key] = ProgressExercise(id=row.id, name=row.name, points=[])
        if page:
            revision.update(
                f"{row.id}/{row.version}/{row.session_id}/{row.session_version};".encode()
            )
            if not start < total <= start + PAGE_SIZE:
                continue
        groups[key].points.append(
            ProgressPoint(
                id=row.id,
                sessionId=row.session_id,
                packageId=row.purchase_id,
                date=row.training_date,
                load=float(row.load_kg),
                reps=row.reps,
                sets=row.sets,
            )
        )
    package_total = len(counts or {})
    window = None
    if page and start and start >= max(total, package_total):
        raise conflict()
    if page and max(total, package_total) > PAGE_SIZE:
        if counts is not None:
            for key, count in counts.items():
                revision.update(f"{key}/{count};".encode())
            counts = dict(list(counts.items())[start : start + PAGE_SIZE])
        window = ProgressWindow(
            page=page, total=total, packageTotal=package_total, revision=revision.hexdigest()
        )
    return ClientProgress(
        clientId=identity,
        exercises=[exercise for exercise in groups.values() if exercise.points],
        completedByPackage=counts,
        window=window,
    )
