"""Capture typed compensation evidence inside an explicitly selected domain transaction."""

from datetime import timedelta
from functools import lru_cache, wraps
from inspect import signature
from uuid import uuid4

from sqlalchemy import ARRAY, Uuid, any_, bindparam, event, func, literal, select
from sqlalchemy.dialects.postgresql import array

from app.api.package_action_review import digest
from app.models import communications, media, people, training
from app.models import session_mutations as history

SOURCES = {
    training.TrainingSession: history.MutationSession,
    people.Client: history.MutationClient,
    training.PackagePurchase: history.MutationPurchase,
    training.PurchaseScheduleSlot: history.MutationSlot,
    people.Trainer: history.MutationTrainer,
    people.StaffUser: history.MutationUser,
    training.ExercisePlanItem: history.MutationPlan,
    training.ExercisePlanDetail: history.MutationDetail,
    training.ExerciseResult: history.MutationResult,
    media.MediaAsset: history.MutationMedia,
    communications.ChangeRequest: history.MutationRequest,
}
FIELDS = {
    model: [
        c.name
        for c in snapshot.__table__.columns
        if c.name not in {"mutation_id", "entity_id", "side"}
    ]
    for model, snapshot in SOURCES.items()
}
LABELS = {
    "session.details": "Session booking changed",
    "session.change": "Session time or Trainer change",
    "session.time": "Session time change",
    "session.trainer": "Session Trainer change",
    "session.postpone": "Session postponement",
    "session.plan": "Exercise plan saved",
    "session.copy_plan": "Previous exercise plan copied",
    "session.outcome": "Session outcome saved",
    "session.summary": "Client summary saved",
    "session.handoff": "Session opening recorded",
    "session.recording": "Session recording changed",
    "client.weekly": "Fixed weekly schedule changed",
    "client.assignment": "Client Trainer assignment changed",
    "client.deactivate": "Client deactivated",
    "client.reactivate": "Client reactivated",
    "trainer.deactivate": "Trainer deactivated",
    "trainer.reactivate": "Trainer reactivated",
    "request.resolve": "Session request applied",
}
SESSION_REQUESTS = {"session_time", "session_trainer", "session_postpone", "fixed_weekly_schedule"}


def values(session, model, ids):
    """Read persisted rows in one batch, independent of dirty ORM attribute values."""
    # Empty snapshots need no SQL; avoid repeated round trips while holding write locks.
    if not ids:
        return {}
    table = model.__table__
    rows = (
        session.connection()
        .execute(
            select(table.c.id, *(table.c[name] for name in FIELDS[model])).where(
                table.c.id.in_(ids)
            )
        )
        .mappings()
    )
    return {row["id"]: {name: row[name] for name in FIELDS[model]} for row in rows}


@lru_cache(maxsize=32)
def snapshot_query(models):
    """Reuse only the SQL shape. Each invocation binds its own primary keys."""
    # Each join by primary key adds at most one row. The seed preserves the
    # other snapshots even when a row was deleted by the current flush.
    seed = select(literal(1).label("seed")).subquery()
    query = select(seed)
    for model in models:
        table = model.__table__
        query = query.outerjoin_from(
            seed, table, table.c.id == bindparam(model.__tablename__)
        ).add_columns(table.c.id, *(table.c[name] for name in FIELDS[model]))
    return query


def snapshots(session, groups):
    """Batch point reads without joining collections or coercing typed history to JSON."""
    result = {}
    singles = {}
    for model in SOURCES:
        ids = groups.get(model, ())
        if len(ids) == 1:
            singles[model] = ids[0]
        elif ids:
            result[model] = values(session, model, ids)
    if len(singles) <= 1:
        for model, identity in singles.items():
            result[model] = values(session, model, [identity])
        return result

    query = snapshot_query(tuple(singles))
    keys = {model.__tablename__: identity for model, identity in singles.items()}
    snapshot = session.connection().execute(query, keys).mappings().one()
    for model, identity in singles.items():
        columns = model.__table__.c
        result[model] = {}
        if snapshot[columns.id] is not None:
            result[model][identity] = {name: snapshot[columns[name]] for name in FIELDS[model]}
    return result


def semantic(row):
    return None if row is None else {key: value for key, value in row.items() if key != "version"}


def scope_digest(session, *, client_id=None, trainer_id=None, session_id=None, booking_hashes=None):
    """Bind lifecycle dependents by business state, allowing monotonic compensated versions."""
    condition = (
        training.TrainingSession.id == session_id
        if session_id
        else training.TrainingSession.client_id == client_id
        if client_id
        else training.TrainingSession.trainer_id == trainer_id
    )
    if (
        booking_hashes is not None
        and client_id is None
        and trainer_id is None
        and session_id is None
    ):
        # A queued purchase can change trainer without changing the client's default.
        # Collect only the affected bookings, without creating a broader Undo scope.
        condition = training.TrainingSession.id.in_(booking_hashes)
    rows = session.scalars(
        select(training.TrainingSession).where(condition).order_by(training.TrainingSession.id)
    ).all()
    bookings = [
        [
            row.id,
            {
                name: getattr(row, name)
                for name in FIELDS[training.TrainingSession]
                if name != "version"
            },
        ]
        for row in rows
    ]
    # Scope includes child records, including newly added rows absent from typed patches.
    # Ignore retired additions so undoing a later change can restore this dependency state.
    children = []
    ids = [row.id for row in rows]
    # A client scope already reads all its children in canonical order.
    # Partition that evidence for the changed bookings without additional queries.
    parts = {key: [] for key in ids if booking_hashes is not None and key in booking_hashes}
    # Probe optional children together. Never load signature bytes. Finality
    # evidence is ordered by UUID exactly as in previously saved scopes.
    optional = (training.ExercisePlanItem, training.ExerciseResult, media.MediaAsset)
    finality = (training.Acknowledgement, training.CreditDebit)
    # Bind the roster once, even when validating a large client or Trainer scope.
    scope_ids = any_(bindparam("scope_ids", ids, type_=ARRAY(Uuid())))
    predicates = {}
    for model in optional:
        condition = model.session_id == scope_ids
        if model is not media.MediaAsset:
            condition &= model.retired_at.is_(None)
        predicates[model] = condition
    summary = session.execute(
        select(
            *(select(model.id).where(predicates[model]).exists() for model in optional),
            *(
                select(
                    func.array_agg(
                        array([model.id, model.session_id]), type_=ARRAY(Uuid, dimensions=2)
                    )
                    if parts
                    else func.array_agg(model.id)
                )
                .where(model.session_id == scope_ids)
                .scalar_subquery()
                for model in finality
            ),
        )
    ).one()
    present = dict(zip(optional, summary[: len(optional)], strict=True))
    plan_sessions = {}
    for model in (
        training.ExercisePlanItem,
        training.ExercisePlanDetail,
        training.ExerciseResult,
        media.MediaAsset,
    ):
        if model is training.ExercisePlanDetail:
            if not plan_sessions:
                continue
            condition = model.plan_item_id.in_(plan_sessions)
        elif present[model]:
            condition = predicates[model]
        else:
            continue
        fields = [getattr(model, name) for name in FIELDS[model]]
        for row in session.execute(
            select(model.id, *fields).where(condition).order_by(model.id)
        ).mappings():
            if model is training.ExercisePlanItem:
                plan_sessions[row["id"]] = row["session_id"]
            data = {name: row[name] for name in FIELDS[model]}
            item = [model.__tablename__, row["id"], semantic(data)]
            children.append(item)
            if parts:
                parent = (
                    plan_sessions[row["plan_item_id"]]
                    if model is training.ExercisePlanDetail
                    else row["session_id"]
                )
                if parent in parts:
                    parts[parent].append(item)
    for model, identities in zip(finality, summary[len(optional) :], strict=True):
        if parts:
            grouped = {key: [] for key in parts}
            for child, parent in identities or []:
                if parent in grouped:
                    grouped[parent].append(child)
            for key, group in grouped.items():
                parts[key].append([model.__tablename__, sorted(group)])
            identities = [child for child, _ in identities or []]
        children.append([model.__tablename__, sorted(identities or [])])
    if parts:
        for booking in bookings:
            key = booking[0]
            if key in parts:
                booking_hashes[key] = digest(
                    {"sessions": [booking], "purchases": [], "children": parts[key]}
                )
    purchases = []
    if client_id:
        for row in session.scalars(
            select(training.PackagePurchase)
            .where(training.PackagePurchase.client_id == client_id)
            .order_by(training.PackagePurchase.id)
        ):
            purchases.append(
                [
                    row.id,
                    row.status,
                    row.trainer_id,
                    row.start_date,
                    row.end_date,
                    row.total_sessions,
                ]
            )
    return digest({"sessions": bookings, "purchases": purchases, "children": children})


def remember_locked(session, rows):
    """Retain the original locked state for bulk updates that bypass before_flush."""
    capture = session.info.get("session_mutation_capture")
    if capture is None:
        return
    for row in rows:
        if row not in capture.before:
            capture.before[row] = {key: getattr(row, key) for key in FIELDS[type(row)]}


class Capture:
    """A listener belongs to one Session and is always removed before compensation storage."""

    def __init__(self):
        self.before = {}
        self.notices = set()

    def before_flush(self, session, _context, _instances):
        self.notices.update(row for row in session.new if isinstance(row, communications.Message))
        grouped = {}
        for row in set(session.new) | set(session.dirty) | set(session.deleted):
            if type(row) in SOURCES and row not in self.before:
                grouped.setdefault(type(row), []).append(row)
        persisted = snapshots(
            session,
            {
                model: [row.id for row in rows if row not in session.new]
                for model, rows in grouped.items()
            },
        )
        for model, rows in grouped.items():
            for row in rows:
                self.before[row] = persisted.get(model, {}).get(row.id)

    def changes(self, session):
        result = []
        groups = {}
        for row in self.before:
            groups.setdefault(type(row), []).append(row)
        after = snapshots(
            session, {model: [row.id for row in rows] for model, rows in groups.items()}
        )
        for model in SOURCES:
            for row in groups.get(model, ()):
                old, current = self.before[row], after[model].get(row.id)
                if old != current:
                    result.append((model, row.id, old, current))
        return result


def journal(operation):
    """Wrap only approved reversible owners; nested calls join the outer atomic journal."""
    if operation not in LABELS:
        raise ValueError("Unknown reversible operation")

    def decorate(function):
        @wraps(function)
        def wrapped(session, principal, *args, **kwargs):
            if session.info.get("session_mutation_capture"):
                return function(session, principal, *args, **kwargs)
            bound = signature(function).bind(session, principal, *args, **kwargs)
            key = bound.arguments["key"]
            capture = Capture()
            session.info["session_mutation_capture"] = capture
            event.listen(session, "before_flush", capture.before_flush)
            try:
                result = function(session, principal, *args, **kwargs)
                session.flush()
                changes = capture.changes(session)
            finally:
                event.remove(session, "before_flush", capture.before_flush)
                session.info.pop("session_mutation_capture", None)
            # Availability-only decisions and exact command replays are not session Undo.
            changes = [
                entry
                for entry in changes
                if entry[0] is not communications.ChangeRequest
                or (entry[3] or entry[2])["kind"] in SESSION_REQUESTS
            ]
            if any(
                semantic(before) != semantic(after)
                and (
                    model is not communications.ChangeRequest
                    or before is None
                    and after["status"] == "pending"
                )
                for model, _, before, after in changes
            ):
                persist(session, principal, operation, key, changes, capture.notices)
            return result

        return wrapped

    return decorate


def persist(session, principal, operation, key, changes, notices):
    """Store typed originals and one discoverable notice in the same business transaction."""
    identity = uuid4()
    bookings = [
        after or before for model, _, before, after in changes if model is training.TrainingSession
    ]
    first = bookings[0] if bookings else None
    from app.api.messages import scope

    visible = (
        select(communications.Message.id)
        .where(communications.Message.id.in_([row.id for row in notices]), scope(principal))
        .order_by(communications.Message.id)
        .limit(1)
        .scalar_subquery()
    )
    now, notice_id = session.execute(select(func.clock_timestamp(), visible)).one()
    if notice_id is None:
        notice = communications.Message(
            kind="session_update",
            title=LABELS[operation],
            body=(
                "Undo is available for 24 hours while affected records remain eligible. "
                "Original history is retained."
            ),
            client_id=first["client_id"] if first else None,
            purchase_id=first["purchase_id"] if first else None,
            actor_id=principal.user_id,
            actor_name=principal.name,
        )
        session.add(notice)
        session.flush()
        notice_id = notice.id
        trainer_ids = {row["trainer_id"] for row in bookings}
        trainer_users = select(people.Trainer.user_id).where(people.Trainer.id.in_(trainer_ids))
        recipients = set(
            session.scalars(
                select(people.StaffUser.id).where(
                    people.StaffUser.status == "active",
                    (people.StaffUser.role == "owner")
                    | (people.StaffUser.id == principal.user_id)
                    | people.StaffUser.id.in_(trainer_users),
                )
            )
        )
        for user in recipients:
            session.add(communications.MessageReceipt(message_id=notice.id, user_id=user))
    session.add(
        history.SessionMutation(
            id=identity,
            operation=operation,
            request_key=key,
            actor_role=principal.role,
            trainer_id=principal.trainer_id,
            actor_id=principal.user_id,
            actor_name=principal.name,
            message_id=notice_id,
            expires_at=now + timedelta(hours=24),
        )
    )
    session.flush()
    retired = {
        entity_id
        for model, entity_id, before, after in changes
        if model is training.ExercisePlanItem
        and before
        and after
        and before["retired_at"] is None
        and after["retired_at"] is not None
    }
    if retired:
        captured_media = {
            entity_id for model, entity_id, _, _ in changes if model is media.MediaAsset
        }
        for asset in session.scalars(
            select(media.MediaAsset).where(
                media.MediaAsset.original_plan_item_id.in_(retired),
                media.MediaAsset.session_id.is_not(None),
                media.MediaAsset.status == "ready",
                media.MediaAsset.expires_at > now,
            )
        ):
            if asset.id not in captured_media:
                data = {name: getattr(asset, name) for name in FIELDS[media.MediaAsset]}
                changes.append((media.MediaAsset, asset.id, data, data))
    clients, trainers = set(), set()
    for model, entity_id, before, after in changes:
        for side, data in (("before", before), ("after", after)):
            if data is not None:
                session.add(
                    SOURCES[model](mutation_id=identity, entity_id=entity_id, side=side, **data)
                )
        if model is people.Client and semantic(before) != semantic(after):
            clients.add(entity_id)
        if model is training.PurchaseScheduleSlot:
            clients.add(
                session.get(training.PackagePurchase, (after or before)["purchase_id"]).client_id
            )
        if model is people.Trainer and semantic(before) != semantic(after):
            trainers.add(entity_id)
    booking_hashes = {
        entity_id: None for model, entity_id, _, _ in changes if model is training.TrainingSession
    }
    for client in clients:
        session.add(
            history.MutationScope(
                mutation_id=identity,
                client_id=client,
                sha256=scope_digest(
                    session,
                    client_id=client,
                    booking_hashes=booking_hashes
                    if operation in {"client.reactivate", "client.assignment", "client.weekly"}
                    else None,
                ),
            )
        )
    for trainer in trainers:
        session.add(
            history.MutationScope(
                mutation_id=identity,
                trainer_id=trainer,
                sha256=scope_digest(session, trainer_id=trainer),
            )
        )

    if (
        operation
        in {
            "client.assignment",
            "trainer.deactivate",
            "session.postpone",
            "session.change",
            "request.resolve",
        }
        and not clients
        and len(booking_hashes) > 1
    ):
        scope_digest(session, booking_hashes=booking_hashes)
    for booking_id, fingerprint in booking_hashes.items():
        session.add(
            history.MutationScope(
                mutation_id=identity,
                session_id=booking_id,
                sha256=fingerprint or scope_digest(session, session_id=booking_id),
            )
        )
