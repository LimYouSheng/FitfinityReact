"""Bounded, authorized read projections for the canonical staff directory screens."""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from app.api.intake import client_pending, completed_form_count
from app.api.remuneration import cycle_for
from app.api.schemas import (
    DirectoryPackage,
    DirectorySnapshot,
    OwnerTrainerOnboardingPolicy,
    PackagePolicy,
    TrainerDefaultRates,
    TrainerOnboardingPolicy,
)
from app.auth.errors import AuthError
from app.authorization import (
    active_cover,
    client_profile_scope,
    client_view_scope,
    coaching_scope,
    session_scope,
)
from app.models.communications import ChangeRequest, RequestSlot
from app.models.people import Client, ClientPerson, Trainer, TrainerAvailability
from app.models.staff import StaffInvitation
from app.models.training import (
    Acknowledgement,
    CreditDebit,
    PackagePurchase,
    PackageTemplate,
    PackageTemplateRevision,
    PurchaseScheduleSlot,
    TrainingSession,
)

# A complete snapshot fits the agreed 200–300 clients/5–10 trainers. Never truncate it.
# Replace this contract with server pagination before increasing these explicit bounds.
MAX_RECORDS = 2000


def check_capacity(overflow):
    if overflow:
        raise AuthError("directory_capacity", "The directory could not be loaded completely.", 503)


def bounded(session, statement, maximum=MAX_RECORDS, *, scalars=True):
    fetch = session.scalars if scalars else session.execute
    rows = fetch(statement.limit(maximum + 1)).all()
    check_capacity(len(rows) > maximum)
    return rows


def fields(record):
    return {column.key: getattr(record, column.key) for column in record.__table__.columns}


def last_attendance(principal):
    """Singapore booking time of the most recent visible, completed, signed visit."""
    signed = (
        select(Acknowledgement.id)
        .where(
            Acknowledgement.session_id == TrainingSession.id,
            Acknowledgement.method == "signature",
        )
        .exists()
    )
    visible = session_scope(principal)
    if principal.role == "trainer":
        visible &= TrainingSession.trainer_id == principal.trainer_id
    return (
        select(TrainingSession.training_date + TrainingSession.starts_at)
        .where(
            TrainingSession.client_id == Client.id,
            TrainingSession.status == "completed",
            TrainingSession.training_date.is_not(None),
            signed,
            visible,
        )
        .correlate(Client)
        .order_by(TrainingSession.training_date.desc(), TrainingSession.starts_at.desc())
        .limit(1)
        .scalar_subquery()
    )


def client_records(principal, *, direct=False):
    return select(Client).where(
        client_view_scope(principal) if direct else client_profile_scope(principal)
    )


def awaiting_first_sign_in():
    return (
        select(StaffInvitation.user_id)
        .where(StaffInvitation.user_id == Trainer.user_id, StaffInvitation.first_sign_in_pending)
        .exists()
    )


def trainer_records(principal):
    query = select(Trainer)
    return (
        query if principal.manages_operations else query.where(Trainer.id == principal.trainer_id)
    )


@dataclass
class CoachingRows:
    """Transaction-local locked records for the prepared page. Never serialize these rows."""

    ids: set
    clients: dict = field(default_factory=dict)
    people: dict = field(default_factory=lambda: defaultdict(list))


def snapshot(
    session,
    principal,
    *,
    email_corrections=False,
    client_ids=None,
    trainer_ids=None,
    include_packages=True,
    coaching=None,
    direct=False,
):
    client_query = client_records(principal, direct=direct).order_by(Client.id)
    trainer_query = trainer_records(principal).order_by(Trainer.id)
    if client_ids is not None:
        client_query = client_query.where(Client.id.in_(client_ids))
    attended = (
        {}
        if client_ids == []
        else dict(
            bounded(
                session,
                client_query.add_columns(last_attendance(principal)).with_for_update(
                    read=True, of=Client
                ),
                scalars=False,
            )
        )
    )
    clients = list(attended)

    intake_ids = [c.id for c in clients if c.requires_intake]
    pending = (
        set(session.scalars(select(Client.id).where(Client.id.in_(intake_ids), client_pending())))
        if intake_ids
        else set()
    )
    if client_ids is not None:
        # Preserve Trainer scope even when a historical purchase names another Trainer.
        if clients:
            historical = select(PackagePurchase.trainer_id).where(
                PackagePurchase.client_id.in_([c.id for c in clients])
            )
            trainer_query = trainer_query.where(
                Trainer.id.in_([c.trainer_id for c in clients] + (trainer_ids or []))
                | Trainer.id.in_(historical)
            )
            trainer_ids = None
        elif trainer_ids:
            trainer_query = trainer_query.where(Trainer.id.in_(trainer_ids))
        else:
            trainer_ids = []
    elif trainer_ids is not None:
        trainer_query = trainer_query.where(Trainer.id.in_(trainer_ids))
    trainer_rows = (
        []
        if trainer_ids == []
        else bounded(
            session,
            trainer_query.add_columns(awaiting_first_sign_in()).with_for_update(
                read=True, of=Trainer
            ),
            scalars=False,
        )
    )
    trainers = [trainer for trainer, _ in trainer_rows]
    client_ids, trainer_ids = [c.id for c in clients], [t.id for t in trainers]
    coaching_ids = (
        set(client_ids)
        if principal.manages_operations or not client_ids
        else set(
            session.scalars(
                select(Client.id).where(
                    Client.id.in_(client_ids),
                    coaching_scope(principal)
                    | (active_cover(principal) if direct or coaching is not None else False),
                )
            )
        )
    )
    if coaching is not None:
        coaching.clients.update(
            {c.id: c for c in clients if c.id in coaching_ids and c.id in coaching.ids}
        )
    people = defaultdict(list)
    purchases = []
    if client_ids:
        persons = (
            select(ClientPerson)
            .where(ClientPerson.client_id.in_(client_ids))
            .order_by(ClientPerson.client_id, ClientPerson.position)
        )
        if coaching is not None:
            persons = persons.with_for_update(read=True)
        for person in bounded(session, persons, MAX_RECORDS * 2):
            people[person.client_id].append(fields(person))
            if coaching is not None and person.client_id in coaching.clients:
                coaching.people[person.client_id].append(person)
        usage = (
            select(
                CreditDebit.purchase_id,
                func.count().label("used"),
                func.max(CreditDebit.created_at).label("latest"),
            )
            .where(
                CreditDebit.purchase_id.in_(
                    select(PackagePurchase.id).where(PackagePurchase.client_id.in_(client_ids))
                )
            )
            .group_by(CreditDebit.purchase_id)
            .subquery()
        )
        # A calendar page cannot establish that the rest of the purchase has
        # no outstanding cover. Match the full package-action review predicate.
        covered = (
            select(TrainingSession.id)
            .where(
                TrainingSession.purchase_id == PackagePurchase.id,
                TrainingSession.status.not_in(("completed", "cancelled")),
                TrainingSession.trainer_id.is_distinct_from(PackagePurchase.trainer_id),
            )
            .exists()
        )
        purchases = session.execute(
            select(
                PackagePurchase,
                Trainer.name,
                func.coalesce(usage.c.used, 0),
                usage.c.latest,
                covered,
            )
            .join_from(PackagePurchase, Trainer, Trainer.id == PackagePurchase.trainer_id)
            .outerjoin(usage, usage.c.purchase_id == PackagePurchase.id)
            .where(PackagePurchase.client_id.in_(client_ids))
            .order_by(PackagePurchase.start_date, PackagePurchase.id)
            .limit(MAX_RECORDS + 1)
            .with_for_update(read=True, of=PackagePurchase)
        ).all()
        if len(purchases) > MAX_RECORDS:
            raise AuthError(
                "directory_capacity", "The directory could not be loaded completely.", 503
            )
    purchase_ids = [row[0].id for row in purchases]
    slots = defaultdict(list)
    by_client = defaultdict(list)
    if purchase_ids:
        for slot in bounded(
            session,
            select(PurchaseScheduleSlot)
            .where(PurchaseScheduleSlot.purchase_id.in_(purchase_ids))
            .order_by(PurchaseScheduleSlot.weekday),
            MAX_RECORDS * 7,
        ):
            slots[slot.purchase_id].append(fields(slot))
        for purchase, trainer_name, used, latest, has_cover in purchases:
            by_client[purchase.client_id].append(
                {
                    **fields(purchase),
                    "used": used,
                    "has_unfinished_cover": has_cover,
                    "fully_used_at": latest if used >= purchase.total_sessions else None,
                    "trainer_name": trainer_name,
                    "schedule": slots[purchase.id],
                }
            )
    availability = defaultdict(list)
    if trainer_ids:
        for slot in bounded(
            session,
            select(TrainerAvailability)
            .where(TrainerAvailability.trainer_id.in_(trainer_ids))
            .order_by(TrainerAvailability.weekday, TrainerAvailability.starts_at),
            MAX_RECORDS * 7,
        ):
            availability[slot.trainer_id].append(fields(slot))
    packages = []
    if include_packages and (
        principal.manages_operations
        or any(
            (t.can_add_client or t.can_manage_packages) and t.status == "active" for t in trainers
        )
    ):
        templates = bounded(
            session, select(PackageTemplate).order_by(PackageTemplate.id).with_for_update(read=True)
        )
        # Template lifecycle version and immutable terms revision are separate counters.
        latest = (
            select(
                PackageTemplateRevision.template_id,
                func.max(PackageTemplateRevision.revision).label("revision"),
            )
            .where(PackageTemplateRevision.template_id.in_([t.id for t in templates]))
            .group_by(PackageTemplateRevision.template_id)
            .subquery()
        )
        revisions = {
            row.template_id: row
            for row in session.scalars(
                select(PackageTemplateRevision).join(
                    latest,
                    (PackageTemplateRevision.template_id == latest.c.template_id)
                    & (PackageTemplateRevision.revision == latest.c.revision),
                )
            )
        }
        for template in templates:
            revision = revisions.get(template.id)
            if revision is None:
                raise AuthError("directory_incomplete", "Package details are unavailable.", 503)
            packages.append(
                DirectoryPackage(
                    id=template.id,
                    version=template.version,
                    revision=revision.revision,
                    status=template.status,
                    name=revision.name,
                    total_sessions=revision.total_sessions,
                    validity_days=revision.validity_days,
                )
            )
    # Validate through explicit allowlists; ORM fields such as health_notes never escape.
    from app.api.schemas import (
        DirectoryClient,
        DirectoryPerson,
        DirectoryPurchase,
        DirectorySlot,
        DirectoryTrainer,
        OperationalTrainer,
    )

    def project(model, value):
        return model.model_validate({key: value[key] for key in model.model_fields})

    # Only disclose counts to viewers who can manage these people's forms.
    own_trainer = next((t for t in trainers if t.id == principal.trainer_id), None)
    intake_visible = set()
    if principal.manages_operations:
        intake_visible = pending
    elif own_trainer and own_trainer.status == "active":
        for client in clients:
            if client.id not in pending:
                continue
            rows = by_client[client.id]
            if (not rows and client.trainer_id == own_trainer.id) or any(
                p["trainer_id"] == own_trainer.id
                and p["status"] == "active"
                and p["used"] < p["total_sessions"]
                for p in rows
            ):
                intake_visible.add(client.id)

    remaining = {}
    if intake_visible:
        completed = select(ClientPerson.id, completed_form_count()).where(
            ClientPerson.client_id.in_(intake_visible)
        )
        remaining = {key: max(0, 11 - count) for key, count in session.execute(completed)}

    waiting = [t.id for t in trainers if t.awaiting_availability and t.status == "active"]
    awaiting_review = set()
    if waiting:
        proposals = (
            select(ChangeRequest.trainer_id)
            .join(Trainer, Trainer.id == ChangeRequest.trainer_id)
            .join(RequestSlot, RequestSlot.request_id == ChangeRequest.id)
            .where(
                ChangeRequest.trainer_id.in_(waiting),
                ChangeRequest.kind == "trainer_availability",
                ChangeRequest.status == "pending",
                ChangeRequest.expected_version == Trainer.version,
                RequestSlot.side == "new",
            )
            .distinct()
        )
        awaiting_review = set(session.scalars(proposals))

    projected_clients = []
    for client in clients:
        client_people = [project(DirectoryPerson, p) for p in people[client.id]]
        if len(client_people) != (2 if client.kind == "couple" else 1):
            raise AuthError("directory_incomplete", "Client details are unavailable.", 503)
        client_purchases = [
            project(
                DirectoryPurchase,
                {**p, "schedule": [project(DirectorySlot, slot) for slot in p["schedule"]]},
            )
            for p in by_client[client.id]
        ]
        projected_clients.append(
            project(
                DirectoryClient,
                {
                    **fields(client),
                    "intake_pending": client.id in pending,
                    "intake_remaining": [remaining[p.id] for p in client_people]
                    if client.id in intake_visible
                    else None,
                    "last_attended_at": attended[client].replace(tzinfo=ZoneInfo("Asia/Singapore"))
                    if attended[client] is not None
                    else None,
                    "remarks": client.remarks if client.id in coaching_ids else "",
                    "people": client_people,
                    "purchases": client_purchases,
                    "start_date": min(
                        by_client[client.id],
                        key=lambda p: (p["created_at"], p["start_date"], p["id"]),
                    )["start_date"]
                    if client_purchases
                    else None,
                },
            )
        )
    projected_trainers = [
        project(
            DirectoryTrainer
            if principal.role == "trainer" or principal.manages("trainerRates")
            else OperationalTrainer,
            {
                **fields(t),
                "awaiting_first_sign_in": first_sign_in_pending,
                "availability_pending_approval": t.id in awaiting_review,
                "availability": [project(DirectorySlot, s) for s in availability[t.id]],
            },
        )
        for t, first_sign_in_pending in trainer_rows
    ]
    now = datetime.now(UTC)
    return DirectorySnapshot(
        trainerEmailCorrections=email_corrections,
        remunerationWorkflows=principal.role == "trainer" or principal.manages("remuneration"),
        currentPayCycle=cycle_for(now.astimezone(ZoneInfo("Asia/Singapore")).date()),
        schemaVersion=1,
        viewerId=principal.user_id,
        serverAt=now,
        businessDate=now.astimezone(ZoneInfo("Asia/Singapore")).date(),
        timeZone="Asia/Singapore",
        clients=projected_clients,
        trainers=projected_trainers,
        packages=packages,
        packagePolicy=PackagePolicy(),
        trainerOnboardingPolicy=(
            OwnerTrainerOnboardingPolicy()
            if principal.role == "owner"
            else TrainerOnboardingPolicy(
                trainerRates=TrainerDefaultRates() if principal.manages("trainerRates") else None
            )
        ),
    )
