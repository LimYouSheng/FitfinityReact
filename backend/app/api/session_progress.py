"""Derive client charts from scoped, signed, persisted measured outcomes."""

from datetime import date
from uuid import UUID

from pydantic import Field
from sqlalchemy import exists, func, select

from app.api.schemas import Contract
from app.auth.errors import AuthError
from app.authorization import (
    active_cover,
    can_coach_client,
    profile_reader,
    session_scope,
    unavailable,
)
from app.models.training import Acknowledgement, ExerciseResult, TrainingSession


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


class ClientProgress(Contract):
    clientId: UUID
    exercises: list[ProgressExercise]
    completedByPackage: dict[UUID, int] | None = Field(default=None, exclude_if=lambda v: v is None)


def read(session, principal, identity, *, include_counts=False):
    """Allow progress viewing during cover without granting report sharing."""
    profile_reader(session, principal, identity)
    return read_authorized(session, principal, [identity], include_counts=include_counts)[identity]


def for_client(session, principal, client, *, include_counts=False):
    """The caller already locked the client in scope. Cover rights alone cannot share progress."""
    identity = client.id
    if not can_coach_client(session, principal, client.id):
        raise unavailable()
    return read_authorized(
        session, principal, [identity], include_counts=include_counts, profile=False
    )[identity]


def read_authorized(session, principal, client_ids, *, include_counts, profile=True):
    """Only profile views can include additional progress visible during cover."""
    if not client_ids:
        return {}
    from app.models.people import Client

    # Profile charts do not authorize opening recordings or session details.
    visible = session_scope(principal)
    if profile and not principal.manages_operations:
        visible = visible | TrainingSession.client_id.in_(
            select(Client.id).where(Client.id.in_(client_ids), active_cover(principal))
        )
    rows = session.execute(
        select(ExerciseResult, TrainingSession)
        .join(TrainingSession, ExerciseResult.session_id == TrainingSession.id)
        .where(
            TrainingSession.client_id.in_(client_ids),
            TrainingSession.status == "completed",
            TrainingSession.training_date.is_not(None),
            visible,
            ExerciseResult.retired_at.is_(None),
            exists().where(
                Acknowledgement.session_id == TrainingSession.id,
                Acknowledgement.method == "signature",
            ),
        )
        .order_by(
            TrainingSession.training_date,
            TrainingSession.starts_at,
            TrainingSession.id,
            ExerciseResult.id,
        )
        .limit(2000 * len(client_ids) + 1)
    ).all()
    by_client = {key: [] for key in client_ids}
    for result, booking in rows:
        by_client[booking.client_id].append((result, booking))
    counts = {key: {} for key in client_ids}
    if include_counts:
        for key, purchase, count in session.execute(
            select(
                TrainingSession.client_id,
                TrainingSession.purchase_id,
                func.count(TrainingSession.id),
            )
            .where(
                TrainingSession.client_id.in_(client_ids),
                TrainingSession.status == "completed",
                visible,
            )
            .group_by(TrainingSession.client_id, TrainingSession.purchase_id)
            .limit(2000 * len(client_ids) + 1)
        ):
            counts[key][purchase] = count
    return {
        key: project(key, group, counts[key] if include_counts else None)
        for key, group in by_client.items()
    }


def project(identity, rows, counts):
    if len(rows) > 2000 or (counts and len(counts) > 2000):
        raise AuthError("progress_capacity", "Client progress could not be loaded completely.", 503)
    groups = {}
    for result, booking in rows:
        key = result.name.casefold()
        group = groups.setdefault(key, ProgressExercise(id=result.id, name=result.name, points=[]))
        group.points.append(
            ProgressPoint(
                id=result.id,
                sessionId=booking.id,
                packageId=booking.purchase_id,
                date=booking.training_date,
                load=float(result.load_kg),
                reps=result.reps,
                sets=result.sets,
            )
        )
    return ClientProgress(
        clientId=identity, exercises=list(groups.values()), completedByPackage=counts
    )
