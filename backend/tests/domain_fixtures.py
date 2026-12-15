"""Small, deterministic relational fixtures; all records live in the isolated test database."""

from datetime import date, time, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.database import Database
from app.models.people import Client, ClientPerson, StaffUser, Trainer
from app.models.training import (
    ExercisePlanItem,
    PackagePurchase,
    PackageTemplate,
    PackageTemplateRevision,
    PurchaseScheduleSlot,
    TrainingSession,
)
from app.persistence import add_client, add_purchase


@pytest.fixture
def domain_db(database_settings, migrate):
    migrate()
    db = Database(database_settings)
    yield db
    db.close()


def person(name="Client One"):
    return ClientPerson(
        name=name,
        email="client@example.test",
        phone_country_code="+65",
        phone_number="91234567",
        birthday=date(1990, 1, 1),
        gender="Other",
        emergency_name="Contact One",
        emergency_relationship="Friend",
        emergency_country_code="+65",
        emergency_number="91234568",
    )


def purchase_parts(graph, start_date=None, *, client_id=None, stage="queued"):
    start = start_date or graph["end_date"] + timedelta(days=1)
    client = client_id or graph["client_id"]
    slot_id = uuid4()
    purchase = PackagePurchase(
        client_id=client,
        template_id=graph["template_id"],
        template_revision=1,
        name="Two sessions",
        total_sessions=2,
        validity_days=90,
        sessions_per_week=1,
        free_gym=False,
        start_date=start,
        end_date=start + timedelta(days=89),
        purchased_trainer_id=graph["trainer_id"],
        trainer_id=graph["trainer_id"],
        stage=stage,
    )
    slot = PurchaseScheduleSlot(
        id=slot_id,
        weekday=start.weekday(),
        starts_at=time(10),
        ends_at=time(11),
        purchased_weekday=start.weekday(),
        purchased_starts_at=time(10),
        purchased_ends_at=time(11),
    )
    bookings = [
        TrainingSession(
            client_id=client,
            trainer_id=graph["trainer_id"],
            session_number=number,
            schedule_slot_id=slot_id,
            training_date=start + timedelta(days=(number - 1) * 7),
            starts_at=time(10),
            ends_at=time(11),
        )
        for number in (1, 2)
    ]
    return purchase, [slot], [], bookings


@pytest.fixture
def graph(domain_db, request):
    with domain_db.transaction() as session:
        owner = StaffUser(name="Owner Original", email="owner@example.test", role="owner")
        user = StaffUser(name="Trainer One", email="trainer@example.test", role="trainer")
        session.add_all([owner, user])
        session.flush()
        trainer = Trainer(
            user_id=user.id,
            name=user.name,
            email=user.email,
            birthday=date(1985, 1, 1),
            phone_country_code="+65",
            phone_number="91234569",
            gender="Other",
            trainer_type="Strength",
            peak_rate_cents=8000,
            off_peak_rate_cents=5500,
        )
        session.add(trainer)
        session.flush()
        client = add_client(
            session, Client(kind="individual", name="Client One", trainer_id=trainer.id), [person()]
        )
        current = getattr(request, "param", None) == "current_cycle"
        template = PackageTemplate()
        session.add(template)
        session.flush()
        session.add(
            PackageTemplateRevision(
                template_id=template.id,
                revision=1,
                name="Two sessions",
                total_sessions=1 if current else 2,
                validity_days=90,
                actor_id=owner.id,
                actor_name=owner.name,
            )
        )
        session.flush()
        today = session.scalar(
            text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date")
        )
        # New-purchase tests need future bookings; historical domain evidence retains
        # its existing past-cycle fixture unless the test explicitly requests otherwise.
        start = (
            today + timedelta(days=1)
            if getattr(request, "param", None) == "future"
            else (today.replace(day=1) - timedelta(days=45)).replace(day=16)
        )
        if current:
            start = (
                today.replace(day=16)
                if today.day >= 16
                else (today.replace(day=1) - timedelta(days=1)).replace(day=16)
            )
        values = {
            "owner_id": owner.id,
            "user_id": user.id,
            "trainer_id": trainer.id,
            "client_id": client.id,
            "template_id": template.id,
            "start_date": start,
            "end_date": start + timedelta(days=89),
        }
        purchase, slots, preferences, bookings = purchase_parts(values, start, stage="current")
        if current:
            purchase.total_sessions = 1
            bookings = bookings[:1]
        add_purchase(session, purchase, slots, preferences, bookings, expected_client_version=1)
        values.update(
            purchase_id=purchase.id,
            session_id=bookings[0].id,
            second_session_id=bookings[1].id if len(bookings) > 1 else None,
            client_version=client.version,
        )
        return values


@pytest.fixture
def future_purchase(domain_db, graph, request):
    with domain_db.transaction() as session:
        purchase, slots, preferences, bookings = purchase_parts(graph)
        count = getattr(request, "param", 2)
        if count > 2:
            template = PackageTemplate()
            session.add(template)
            session.flush()
            days = max(90, count * 7)
            purchase.template_id = template.id
            purchase.total_sessions = count
            purchase.name = "Weekly sessions"
            purchase.validity_days = days
            purchase.end_date = purchase.start_date + timedelta(days=days - 1)
            session.add(
                PackageTemplateRevision(
                    template_id=template.id,
                    revision=1,
                    name=purchase.name,
                    total_sessions=count,
                    validity_days=days,
                    actor_id=graph["owner_id"],
                    actor_name="Owner Original",
                )
            )
            session.flush()
            for index in range(2, count):
                bookings.append(
                    TrainingSession(
                        client_id=purchase.client_id,
                        trainer_id=purchase.trainer_id,
                        session_number=index + 1,
                        schedule_slot_id=slots[0].id,
                        training_date=purchase.start_date + timedelta(weeks=index),
                        starts_at=slots[0].starts_at,
                        ends_at=slots[0].ends_at,
                    )
                )
        add_purchase(
            session,
            purchase,
            slots,
            preferences,
            bookings,
            expected_client_version=graph["client_version"],
        )
        session.add(ExercisePlanItem(session_id=bookings[0].id, position=1, name="Retain squat"))
        return purchase.id, [row.id for row in bookings]


@pytest.fixture
def weekly_calendar(domain_db, graph):
    """Five clients share a trainer and weekday, each on a twelve-session package."""
    with domain_db.transaction() as session:
        template = PackageTemplate()
        session.add(template)
        session.flush()
        session.add(
            PackageTemplateRevision(
                template_id=template.id,
                revision=1,
                name="Weekly sessions",
                total_sessions=12,
                validity_days=90,
                actor_id=graph["owner_id"],
                actor_name="Owner Original",
            )
        )
        session.flush()
        clients = []
        for hour in (10, 8, 9, 14, 15):
            member = person(f"Member {hour}")
            member.email = f"member-{hour}@example.test"
            client = add_client(
                session,
                Client(kind="individual", name=member.name, trainer_id=graph["trainer_id"]),
                [member],
            )
            data = dict(graph, client_id=client.id, template_id=template.id)
            start = graph["end_date"] + timedelta(days=7)
            purchase, slots, preferences, _ = purchase_parts(data, start, stage="current")
            purchase.name, purchase.total_sessions = "Weekly sessions", 12
            slot = slots[0]
            slot.starts_at = slot.purchased_starts_at = time(hour)
            slot.ends_at = slot.purchased_ends_at = time(hour + 1)
            bookings = [
                TrainingSession(
                    client_id=client.id,
                    trainer_id=graph["trainer_id"],
                    session_number=i + 1,
                    schedule_slot_id=slot.id,
                    training_date=start + timedelta(weeks=i),
                    starts_at=slot.starts_at,
                    ends_at=slot.ends_at,
                )
                for i in range(12)
            ]
            add_purchase(session, purchase, slots, preferences, bookings, expected_client_version=1)
            session.add(
                ExercisePlanItem(session_id=bookings[0].id, position=1, name="Retain squat")
            )
            clients.append(
                dict(
                    data,
                    purchase_id=purchase.id,
                    client_version=client.version,
                    session_id=bookings[0].id,
                    second_session_id=bookings[1].id,
                    start_date=start,
                    end_date=purchase.end_date,
                )
            )
        return clients
