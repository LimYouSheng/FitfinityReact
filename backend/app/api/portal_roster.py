"""Bounded initial roster projections inside the directory's authorized snapshot."""

from collections import defaultdict
from math import ceil

from pydantic import Field
from sqlalchemy import func, select, union

from app.api import assessments, client_notes, directory, session_progress
from app.api.email_changes import PendingEmail, result
from app.api.portal_client_pages import first_pages
from app.api.portal_directory_models import DirectoryPage, subject_revision, subject_scope
from app.api.portal_session_page import SessionPage
from app.api.schemas import ClientAssessmentRecords, Contract
from app.authorization import coaching_scope, unavailable
from app.models.email_changes import StaffEmailChange
from app.models.people import Client, ClientPerson, Trainer
from app.models.training import AssignmentEvent, PackagePurchase, TrainingSession


class PreparedRecord(Contract):
    profile: DirectoryPage
    notes: client_notes.NoteView | None = None
    assessments: ClientAssessmentRecords | None = None
    progress: session_progress.ClientProgress | None = None
    sessions: list[SessionPage] | None = None
    email: PendingEmail | None = None
    assigned: DirectoryPage | None = None


class DirectoryResponse(DirectoryPage):
    prepared: list[PreparedRecord] | None = Field(default=None, exclude_if=lambda v: v is None)


def subset(value, clients):
    trainer_ids = {client.trainer_id for client in clients}
    trainer_ids.update(p.trainer_id for client in clients for p in client.purchases)
    return value.model_copy(
        update={"clients": clients, "trainers": [t for t in value.trainers if t.id in trainer_ids]}
    )


def profile(session, principal, identity, resource, record, value, coaching=None):
    selected = (
        subset(value, [record])
        if resource == "clients"
        else value.model_copy(update={"trainers": [record]})
    )
    scope = subject_scope(session, principal, resource, selected, coaching=coaching)
    return DirectoryPage(
        identity=identity,
        resource=resource,
        subject=record.id,
        scope=scope,
        value=selected,
        revision=subject_revision(resource, record.id, selected, scope),
        total=1,
        page=1,
        pageCount=1,
        query="",
        status="all",
        kind="",
        gender="",
        trainer=None,
        trainerChoices=[],
        typeChoices=[],
    )


def prepare_clients(session, principal, identity, value):
    ids = [c.id for c in value.clients]
    # Match both the full-profile and coaching checks. Reuse the directory's locked rows.
    clients = {
        c.id: c
        for c in session.scalars(
            directory.client_records(principal)
            .where(Client.id.in_(ids), coaching_scope(principal))
            .order_by(Client.id)
            .with_for_update(read=True)
        )
    }
    people = defaultdict(list)
    for person in session.scalars(
        select(ClientPerson)
        .where(ClientPerson.client_id.in_(clients.keys()))
        .order_by(ClientPerson.client_id, ClientPerson.position)
        .with_for_update(read=True)
    ):
        people[person.client_id].append(person)
    latest = {}
    if principal.manages_operations:
        principal.operations()
        latest = assessments.latest_revisions(
            session, [p.id for group in people.values() for p in group]
        )
    progress = session_progress.read_authorized(
        session, principal, list(clients), include_counts=True
    )
    pages = first_pages(session, principal, identity, ids, value.businessDate)
    records = []
    for client in value.clients:
        key = client.id
        allowed = key in clients
        records.append(
            PreparedRecord(
                profile=profile(session, principal, identity, "clients", client, value, allowed),
                sessions=pages[key],
                progress=progress.get(key),
                notes=client_notes.project_notes(session, principal, clients[key], people[key])
                if allowed
                else None,
                assessments=assessments.project_records(
                    session, principal, clients[key], people[key], latest, value.businessDate
                )
                if principal.manages_operations
                else None,
            )
        )
    return records


def assigned_pages(session, principal, identity, trainer_ids, email_corrections):
    principal.operations()

    def pairs(trainer, client):
        return select(trainer.label("trainer"), client.label("client")).where(
            trainer.in_(trainer_ids)
        )

    # UNION deduplicates clients reachable through multiple historical assignments.
    links = union(
        pairs(Client.trainer_id, Client.id),
        pairs(PackagePurchase.trainer_id, PackagePurchase.client_id),
        pairs(TrainingSession.trainer_id, TrainingSession.client_id),
        pairs(AssignmentEvent.old_trainer_id, AssignmentEvent.client_id),
        pairs(AssignmentEvent.new_trainer_id, AssignmentEvent.client_id),
    ).subquery()
    first = (
        select(PackagePurchase.start_date)
        .where(PackagePurchase.client_id == Client.id)
        .order_by(PackagePurchase.created_at, PackagePurchase.start_date, PackagePurchase.id)
        .limit(1)
        .scalar_subquery()
    )
    order = (
        Client.status != "active",
        first.desc().nulls_last(),
        func.lower(Client.name),
        Client.name,
        Client.id,
    )
    ranked = (
        select(
            links.c.trainer,
            Client.id,
            Client.trainer_id,
            func.count().over(partition_by=links.c.trainer).label("total"),
            func.row_number().over(partition_by=links.c.trainer, order_by=order).label("position"),
        )
        .join_from(links, Client, Client.id == links.c.client)
        .subquery()
    )
    by_trainer = defaultdict(list)
    totals = {}
    clients, trainers = set(), set()
    for row in session.execute(
        select(ranked).where(ranked.c.position <= 10).order_by(ranked.c.position)
    ):
        clients.add(row.id)
        trainers.add(row.trainer_id)
        by_trainer[row.trainer].append(row.id)
        totals[row.trainer] = row.total
    if clients:
        trainers.update(
            session.scalars(
                select(PackagePurchase.trainer_id)
                .where(PackagePurchase.client_id.in_(clients))
                .distinct()
            )
        )
    snapshot = directory.snapshot(
        session,
        principal,
        client_ids=list(clients),
        trainer_ids=list(trainers),
        include_packages=False,
        email_corrections=email_corrections,
    )
    data = {c.id: c for c in snapshot.clients}
    if set(data) != clients:
        raise unavailable()
    return {
        key: DirectoryPage(
            identity=identity,
            resource="clients",
            subject=None,
            value=subset(snapshot, [data[c] for c in by_trainer[key]]),
            total=totals.get(key, 0),
            page=1,
            pageCount=max(1, ceil(totals.get(key, 0) / 10)),
            query="",
            status="all",
            kind="",
            gender="",
            trainer=key,
            assigned=True,
            trainerChoices=[],
            typeChoices=[],
        )
        for key in trainer_ids
    }


def prepare_roster(session, principal, identity, resource, value):
    if not getattr(value, resource):
        return []
    if resource == "clients":
        return prepare_clients(session, principal, identity, value)
    email, assigned = {}, {}
    if principal.manages_operations:
        principal.operations()
        ids = [t.id for t in value.trainers]
        assigned = assigned_pages(session, principal, identity, ids, value.trainerEmailCorrections)
        email = {key: PendingEmail(change=None) for key in ids}
        for key, change in session.execute(
            select(Trainer.id, StaffEmailChange)
            .join(StaffEmailChange, StaffEmailChange.user_id == Trainer.user_id)
            .where(Trainer.id.in_(ids), StaffEmailChange.state.not_in(["completed", "superseded"]))
        ):
            email[key] = PendingEmail(change=result(change))
    return [
        PreparedRecord(
            profile=profile(session, principal, identity, resource, t, value),
            email=email.get(t.id),
            assigned=assigned.get(t.id),
        )
        for t in value.trainers
    ]
