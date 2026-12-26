"""Personal notice visibility, financial exclusions and versioned read-state recovery."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.exc import DBAPIError

from app.api import messages
from app.api.directory import bounded
from app.api.message_schemas import SaveMessageRead
from app.auth.errors import AuthError
from app.authorization import Principal
from app.models.api import MessageReadReceipt
from app.models.communications import (
    ChangeRequest,
    Message,
    MessageReceipt,
    RequestEvent,
    RequestSlot,
)
from app.models.people import Trainer
from app.models.training import TrainingSession
from app.persistence import add_purchase
from tests.domain_fixtures import purchase_parts
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_directory_api import covered_session
from tests.test_evidence_schema import approved
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


def notice(session, graph, recipients=None, **fields):
    row = Message(
        kind=fields.pop("kind", "saved_edit"),
        title=fields.pop("title", "Saved notice"),
        body=fields.pop("body", "Stored message body"),
        actor_id=graph["owner_id"],
        actor_name="Owner",
        **fields,
    )
    session.add(row)
    session.flush()
    for identity in recipients if recipients is not None else [graph["owner_id"]]:
        session.add(MessageReceipt(message_id=row.id, user_id=identity))
    return row.id


def mark(api, identity, read=True, version=1, key=None, **extra):
    return api.post(
        f"/api/messages/{identity}/read-state",
        json={"expectedVersion": version, "read": read, **extra},
        headers={"Idempotency-Key": str(key or uuid4())},
    )


def test_portal_inbox_pages_filter_receipts_before_limit_and_allow_direct_item(
    api, domain_db, graph
):
    with domain_db.transaction() as session:
        ids = [notice(session, graph) for _ in range(12)]
        foreign = notice(session, graph, [graph["user_id"]])
        created = session.scalar(select(Message.created_at).where(Message.id == ids[0]))
        day = created.astimezone(ZoneInfo("Asia/Singapore")).date().isoformat()
    assert mark(api, ids[0]).status_code == 200
    params = {
        "category": "updates",
        "query": "Stored message",
        "start": day,
        "end": day,
    }
    first = api.get("/api/portal/inbox", params=params)
    second = api.get("/api/portal/inbox", params={**params, "page": 2})
    assert first.status_code == second.status_code == 200, (first.text, second.text)
    assert first.json()["total"] == 12
    assert first.json()["unread"] == 11
    assert first.json()["pageCount"] == 2
    combined = first.json()["items"] + second.json()["items"]
    assert [row["id"] for row in combined] == [str(value) for value in sorted(ids)]
    read = api.get("/api/portal/inbox", params={**params, "read": True}).json()
    assert read["total"] == 1 and read["unread"] == 11
    assert read["items"][0]["read"] is True
    assert read["items"][0]["id"] == str(ids[0])
    pinned = max(ids[1:])
    unread = api.get(
        "/api/portal/inbox", params={**params, "read": False, "pinned": f"{pinned},{foreign}"}
    ).json()
    assert unread["total"] == 11 and unread["items"][0]["id"] == str(pinned)
    assert all(not item["read"] and item["id"] != str(foreign) for item in unread["items"])
    direct = api.get("/api/portal/inbox", params={"subject": str(ids[0])})
    assert direct.status_code == 200, direct.text
    assert direct.json()["items"] == read["items"]
    assert api.get("/api/portal/inbox", params={"subject": str(foreign)}).status_code == 404
    assert api.get("/api/portal/inbox", params={"query": "%"}).json()["items"] == []
    with domain_db.transaction() as session:
        change = {
            "kind": "session_update",
            "title": "Session details saved: Amanda",
            "body": "28/12/2026 · 14:00–15:00 → 28/12/2026 · 16:00–17:00\nUpdated by Owner",
        }
        moved = notice(session, graph, **change)
        notice(session, graph, [graph["user_id"]], **change)
        scheduled = notice(session, graph, **{**change, "body": "Open → 28/12/2026 · 14:00–15:00"})
        postponement = {
            "kind": "session_update",
            "title": "Session postponed · Amanda",
            "body": "28/12/2026 · 14:00–15:00 → Open\nPostponed by Owner",
        }
        corrected = notice(
            session,
            graph,
            **{**change, "body": "28/12/2026 · 14:00–15:00 → 28/12/2026 · 14:00–15:30"},
        )
        rescheduled = notice(
            session,
            graph,
            **{**change, "body": "28/12/2026 · 14:00–15:00 → 30/12/2026 · 16:00–17:00"},
        )
        postponed = notice(session, graph, **postponement)
        notice(session, graph, [graph["user_id"]], **postponement)
    for term, expected in (
        ("You postponed Amanda", postponed),
        ("Amanda’s session without setting a new date.", postponed),
        ("You moved Amanda’s session from 14:00 to 16:00", moved),
        ("from 15:00 to 15:30", corrected),
        ("28/12/2026 at 14:00 to 30/12/2026 at 16:00", rescheduled),
        ("for 28/12/2026 at 14:00", scheduled),
        ("Session scheduled", scheduled),
    ):
        filtered = api.get("/api/portal/inbox", params={"query": term}).json()
        assert filtered["total"] == 1
        assert filtered["items"][0]["id"] == str(expected)
    for term in ("Session updated", "You moved Amanda"):
        filtered = api.get("/api/portal/inbox", params={"query": term}).json()
        expected_ids = [moved, rescheduled] + ([corrected] if term == "Session updated" else [])
        assert {row["id"] for row in filtered["items"]} == {str(key) for key in expected_ids}
    assert api.get("/api/portal/inbox", headers={"X-CSRF-Token": "f" * 64}).status_code == 403


def test_inbox_search_uses_the_recipient_copy_before_counting_pages(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    _, _, other = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        reader = [graph["user_id"]]
        package_ids = {
            str(
                notice(
                    session,
                    graph,
                    reader + [graph["owner_id"]],
                    kind="package_added",
                    trainer_id=graph["trainer_id"],
                    title=f"Package added · Jamie {index}",
                    body="12 sessions · 90 days\nAdded by Owner\nPackage Trainer · Trainer One",
                )
            )
            for index in range(12)
        }
        replacements = {
            "Client reassigned": ("client_assignment", "Trainer reassigned · Private client"),
            "Schedule updated": ("package_updated", "Package deactivated · Private client"),
            "Session rates updated": ("trainer_rates", "Session rates updated · Trainer One"),
            "Permissions updated": ("trainer_permissions", "Permissions updated · Trainer One"),
            "Remuneration approved": ("remuneration_approval", "Remuneration approved · Trainer"),
        }
        for kind, title in replacements.values():
            notice(session, graph, reader, kind=kind, trainer_id=other, title=title)

    def page(query, number=1):
        result = api.get("/api/portal/inbox", params={"query": query, "page": number})
        assert result.status_code == 200, result.text
        return result.json()

    assert page("Package added")["total"] == 12
    assert page("Package assigned to you")["total"] == 0
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    first, second = page("Package assigned to you"), page("Package assigned to you", 2)
    assert first["total"] == 12 and first["pageCount"] == 2
    assert {row["id"] for row in first["items"] + second["items"]} == package_ids
    for hidden in ("Package added", "Package Trainer", "Private client"):
        assert page(hidden)["total"] == 0
    for heading in replacements:
        assert [row["title"] for row in page(heading)["items"]] == [heading]
    assert page("View your profile to check your new rates")["total"] == 1
    assert page("Your permissions have changed")["total"] == 1


def test_inbox_search_matches_the_readers_reassignment_sentence(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    _, _, other = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        reader = graph["user_id"]
        assigned = notice(
            session,
            graph,
            [reader, graph["owner_id"]],
            kind="client_assignment",
            trainer_id=graph["trainer_id"],
            title="Trainer reassigned · Jamie",
            body="Sam → Trainer One\n2 upcoming sessions\nReassigned by Owner",
        )
        removed = notice(
            session,
            graph,
            [reader],
            kind="client_assignment",
            trainer_id=other,
            title="Trainer reassigned · Private client",
            body="Trainer One → Sam\n1 upcoming session\nReassigned by Owner",
        )
        transfers = {
            count: notice(
                session,
                graph,
                [reader],
                kind="assignment",
                trainer_id=graph["trainer_id"],
                title=f"{count} reassigned to you",
                body="Assigned by Owner\nReview your upcoming sessions.",
            )
            for count in ("1 session", "2 sessions")
        }

    def matches(query):
        response = api.get("/api/portal/inbox", params={"query": query})
        assert response.status_code == 200, response.text
        return {UUID(row["id"]) for row in response.json()["items"]}

    assert matches("You reassigned Jamie’s package to Trainer One.") == {assigned}
    assert not matches("to you")
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    # The message trigger records the actor's real name from the fixture's staff row.
    assert matches("Owner Original reassigned Jamie’s package to you.") == {assigned}
    assert matches("This client is no longer assigned to you.") == {removed}
    assert not matches("Private client")
    assert not matches("package to Sam")
    for count, identity in transfers.items():
        assert matches(f"Owner Original assigned {count} to you.") == {identity}
    assert matches("to you") == {assigned, removed, *transfers.values()}


def test_inbox_search_matches_the_visible_legacy_content_title(api, domain_db, graph):
    title = "Content saved: Studio\tHours"
    with domain_db.transaction() as session:
        expected = notice(session, graph, kind="content_update", title=title)
        notice(session, graph, [graph["user_id"]], kind="content_update", title=title)
        notice(session, graph, kind="content_update", title="Content saved: Studio Rates")
    for term in ("Studio Hours", " Studio   Hours ", "Studio \tHours"):
        result = api.get("/api/portal/inbox", params={"query": term})
        assert result.status_code == 200, result.text
        assert [(row["id"], row["title"]) for row in result.json()["items"]] == [
            (str(expected), title)
        ]


def test_booking_search_finds_transfer_and_time_change_in_the_same_sentence(api, domain_db, graph):
    slot = "30/12/2026 · 16:00–17:00"
    transfer = {
        "kind": "session_transfer",
        "title": "Session reassigned · Amanda",
        "body": f"{slot}\nMarcus → Rachel\n28/12/2026 · 14:00–15:00 → {slot}\nUpdated by Owner",
    }
    with domain_db.transaction() as session:
        moved = notice(session, graph, **transfer)
        notice(session, graph, [graph["user_id"]], **transfer)
        opened = notice(
            session,
            graph,
            **{**transfer, "body": f"{slot}\nMarcus → Rachel\nOpen → {slot}\nUpdated by Owner"},
        )
        notice(session, graph, **{**transfer, "body": f"{slot}\nMarcus → Rachel\nUpdated by Owner"})
    for term, expected in (
        ("You reassigned Amanda’s session to Rachel and rescheduled it.", moved),
        ("Rachel and scheduled it", opened),
    ):
        result = api.get("/api/portal/inbox", params={"query": term})
        assert result.status_code == 200, result.text
        assert [row["id"] for row in result.json()["items"]] == [str(expected)]


def test_read_unread_replay_keeps_original_receipt_without_reapplying(api, domain_db, graph):
    with domain_db.transaction() as session:
        identity = notice(session, graph, [graph["owner_id"], graph["user_id"]])
    original = api.get("/api/messages").json()[0]
    assert original["read"] is False and original["version"] == 1
    assert original["recipientUserId"] == str(graph["owner_id"])
    assert "readBy" not in original and "recipients" not in original
    key = uuid4()
    read = mark(api, identity, key=key)
    assert read.status_code == 200, read.text
    assert read.json()["read"] is True and read.json()["version"] == 2
    assert mark(api, identity, False, 2).json()["version"] == 3
    assert api.get(f"/api/message-read-saves/{key}").json() == read.json()
    assert mark(api, identity, key=key).json() == read.json()
    latest = api.get("/api/messages").json()[0]
    assert latest["version"] == 3 and latest["read"] is False and latest["readAt"] is None
    assert mark(api, identity).status_code == 409
    assert mark(api, identity, False, 1, key).status_code == 409
    with domain_db.transaction() as session:
        other = session.scalar(
            select(MessageReceipt).where(MessageReceipt.user_id == graph["user_id"])
        )
        assert other.version == 1 and other.read_at is None
        assert session.scalar(select(func.count()).select_from(MessageReadReceipt)) == 2


def test_trainer_only_sees_own_notices_and_cannot_read_another_actor_receipt(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    with domain_db.transaction() as session:
        owner_notice = notice(session, graph)
        trainer_notice = notice(session, graph, [graph["user_id"]])
    key = uuid4()
    assert mark(api, owner_notice, key=key).status_code == 200
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert [row["id"] for row in api.get("/api/messages").json()] == [str(trainer_notice)]
    assert mark(api, owner_notice).status_code == 404
    assert api.get(f"/api/message-read-saves/{key}").status_code == 404
    assert mark(api, trainer_notice).status_code == 200
    assert mark(api, trainer_notice, userId=str(graph["owner_id"])).status_code == 422


@pytest.mark.parametrize("financial", ["trainer_rates", "remuneration_pending", "linked_approval"])
def test_admin_owner_notice_visibility_excludes_financial_content_and_keeps_personal_reads(
    api, invitations, domain_db, graph, auth_service, auth_settings, fake_cognito, financial
):
    with domain_db.transaction() as session:
        generic = notice(session, graph)
    identity = create_admin(api).json()["id"]
    with domain_db.transaction() as session:
        approval_id = approved(session, graph)[0].id if financial == "linked_approval" else None
        row = Message(
            kind="saved_edit" if approval_id else financial,
            title="Financial secret",
            body="Rate amounts",
            remuneration_id=approval_id,
            actor_id=graph["owner_id"],
            actor_name="Owner",
        )
        session.add(row)
        session.flush()
        secret = row.id
        for recipient in [graph["owner_id"], UUID(identity)]:
            session.add(MessageReceipt(message_id=row.id, user_id=recipient))
    assert mark(api, generic).status_code == 200
    login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    rows = api.get("/api/messages").json()
    assert str(secret) not in [row["id"] for row in rows]
    entry = next(row for row in rows if row["id"] == str(generic))
    assert entry["version"] == 0 and entry["read"] is False
    page = api.get("/api/portal/inbox").json()
    assert page["total"] == len(rows)
    assert page["unread"] == sum(not row["read"] for row in rows)
    assert str(secret) not in [row["id"] for row in page["items"]]
    assert api.get("/api/portal/inbox", params={"subject": str(secret)}).status_code == 404
    assert api.get("/api/portal/inbox", params={"category": "remuneration"}).json()["total"] == 0
    assert api.get("/api/portal/inbox", params={"subject": str(generic)}).json()["items"] == [entry]
    assert mark(api, generic, version=0).json()["version"] == 1
    assert mark(api, secret).status_code == 404
    with domain_db.transaction() as session:
        owner = session.scalar(
            select(MessageReceipt).where(
                MessageReceipt.message_id == generic, MessageReceipt.user_id == graph["owner_id"]
            )
        )
        assert owner.version == 2 and owner.read_at is not None


def seed_request(session, graph, kind, **overrides):
    fields = (
        {}
        if kind == "trainer_availability"
        else {"client_id": graph["client_id"], "purchase_id": graph["purchase_id"]}
    )
    if kind == "session_time":
        fields.update(
            session_id=graph["session_id"],
            old_date=graph["start_date"],
            new_date=graph["start_date"],
            old_start=time(10),
            old_end=time(11),
            new_start=time(11),
            new_end=time(12),
        )
    if kind == "session_postpone":
        fields.update(
            session_id=graph["session_id"],
            old_date=graph["start_date"],
            old_start=time(10),
            old_end=time(11),
        )
    if kind == "session_trainer":
        source = session.get(Trainer, graph["trainer_id"])
        replacement = Trainer(
            **{
                c.name: getattr(source, c.name)
                for c in Trainer.__table__.columns
                if c.name not in {"id", "user_id", "email", "created_at", "updated_at", "version"}
            }
        )
        replacement.email = "replacement@example.test"
        session.add(replacement)
        session.flush()
        fields.update(session_id=graph["session_id"], replacement_trainer_id=replacement.id)
    fields.update(overrides)
    request = ChangeRequest(
        kind=kind,
        trainer_id=graph["trainer_id"],
        expected_version=1,
        actor_id=graph["user_id"],
        actor_name="Trainer",
        **fields,
    )
    session.add(request)
    session.flush()
    session.add(
        RequestEvent(
            request_id=request.id,
            sequence=1,
            status="pending",
            actor_id=graph["user_id"],
            actor_name="Trainer",
        )
    )
    if kind in {"trainer_availability", "fixed_weekly_schedule"}:
        slot_id = uuid4()
        for side, hour in [("old", 10), ("new", 11)]:
            session.add(
                RequestSlot(
                    request_id=request.id,
                    side=side,
                    slot_identity=slot_id,
                    weekday=0,
                    starts_at=time(hour),
                    ends_at=time(hour + 1),
                )
            )
    identity = notice(
        session,
        graph,
        [graph["owner_id"], graph["user_id"]],
        request_id=request.id,
        trainer_id=graph["trainer_id"],
    )
    return request.id, identity


@pytest.mark.parametrize(
    "kind",
    [
        "trainer_availability",
        "fixed_weekly_schedule",
        "session_time",
        "session_trainer",
        "session_postpone",
    ],
)
def test_request_projections_keep_exact_old_new_proposal_and_current_status(
    api, domain_db, graph, kind
):
    with domain_db.transaction() as session:
        _, identity = seed_request(session, graph, kind)
    row = next(row for row in api.get("/api/messages").json() if row["id"] == str(identity))
    assert row["request"]["kind"] == kind and row["request"]["status"] == "pending"
    if kind == "session_time":
        assert (
            row["request"]["old_start"] == "10:00:00" and row["request"]["new_start"] == "11:00:00"
        )
    elif kind == "session_postpone":
        assert row["request"]["old_date"] == str(graph["start_date"])
        assert row["request"]["old_start"] == "10:00:00"
        assert (
            row["request"]["new_date"] is None
            and row["request"]["new_start"] is None
            and row["request"]["new_end"] is None
        )
    elif kind == "session_trainer":
        assert row["request"]["replacement_trainer_id"] is not None
    else:
        slots = {slot["side"]: slot for slot in row["request"]["slots"]}
        assert slots["old"]["starts_at"] == "10:00:00" and slots["new"]["starts_at"] == "11:00:00"


def test_renewal_status_uses_later_active_purchases(api, domain_db, graph):
    with domain_db.transaction() as session:
        renewal = Message(
            kind="renewal",
            title="Renewal",
            body="Two sessions left",
            client_id=graph["client_id"],
            purchase_id=graph["purchase_id"],
            actor_id=graph["owner_id"],
            actor_name="Owner",
        )
        session.add(renewal)
        session.flush()
        identity = renewal.id
        session.add(MessageReceipt(message_id=identity, user_id=graph["owner_id"]))
    assert (
        next(row for row in api.get("/api/messages").json() if row["id"] == str(identity))[
            "renewalStatus"
        ]
        == "active"
    )
    with domain_db.transaction() as session:
        purchase, slots, preferences, bookings = purchase_parts(graph)
        add_purchase(
            session,
            purchase,
            slots,
            preferences,
            bookings,
            expected_client_version=graph["client_version"],
        )
    assert (
        next(row for row in api.get("/api/messages").json() if row["id"] == str(identity))[
            "renewalStatus"
        ]
        == "renewed"
    )


def test_concurrent_same_key_replays_once_and_stale_other_command_rejects(domain_db, graph):
    with domain_db.transaction() as session:
        identity = notice(session, graph)
    principal = Principal(graph["owner_id"], "Owner", "owner", None)
    key = uuid4()

    def command(request_key):
        try:
            with domain_db.transaction() as session:
                return messages.save(
                    session,
                    principal,
                    identity,
                    request_key,
                    SaveMessageRead(expectedVersion=1, read=True),
                ).model_dump(mode="json")
        except AuthError as error:
            return error.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(command, [key, key]))
    assert results[0] == results[1]
    assert command(uuid4()) == "state_conflict"
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(MessageReadReceipt)) == 1


def test_rollback_immutable_receipts_and_populated_downgrade(api, domain_db, graph, migrate):
    with domain_db.transaction() as session:
        identity = notice(session, graph)
    principal = Principal(graph["owner_id"], "Owner", "owner", None)
    with pytest.raises(RuntimeError), domain_db.transaction() as session:
        messages.save(
            session, principal, identity, uuid4(), SaveMessageRead(expectedVersion=1, read=True)
        )
        raise RuntimeError("Rollback")
    assert api.get("/api/messages").json()[0]["read"] is False
    assert mark(api, identity).status_code == 200
    with pytest.raises(DBAPIError), domain_db.transaction() as session:
        session.delete(session.scalar(select(MessageReadReceipt)))
    with pytest.raises(DBAPIError, match="populated attribution downgrade refused"):
        migrate("downgrade", "20261013_0017")


@pytest.mark.parametrize(
    "patch",
    [{"expectedVersion": -1}, {"expectedVersion": True}, {"read": "true"}, {"actor": "Owner"}],
)
def test_strict_read_state_input_cannot_spoof_authority(api, domain_db, graph, patch):
    with domain_db.transaction() as session:
        identity = notice(session, graph)
    response = api.post(
        f"/api/messages/{identity}/read-state",
        json={"expectedVersion": 1, "read": True, **patch},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert response.status_code == 422
    assert api.get("/api/messages").json()[0]["read"] is False


def test_complete_collection_and_unknown_targets_fail_closed(api, domain_db, graph, monkeypatch):
    assert mark(api, uuid4()).status_code == 404
    assert api.get(f"/api/message-read-saves/{uuid4()}").status_code == 404
    with domain_db.transaction() as session:
        notice(session, graph)
        notice(session, graph)
    monkeypatch.setattr(
        messages,
        "bounded",
        lambda session, query, maximum=1: bounded(session, query, min(maximum, 1)),
    )
    assert api.get("/api/messages").status_code == 503


def test_home_summary_counts_all_scoped_notices_but_projects_only_three_renewals(
    api, domain_db, graph
):
    with domain_db.transaction() as session:
        for index in range(5):
            row = Message(
                kind="renewal",
                title=f"Renewal {index}",
                body="Two sessions left",
                client_id=graph["client_id"],
                purchase_id=graph["purchase_id"],
                actor_id=graph["owner_id"],
                actor_name="Owner",
            )
            session.add(row)
            session.flush()
            session.add(MessageReceipt(message_id=row.id, user_id=graph["owner_id"]))
        notice(session, graph, recipients=[graph["user_id"]])
    full = api.get("/api/messages").json()
    response = api.get("/api/portal/summary")
    assert response.status_code == 200, response.text
    value = response.json()
    assert value["unread"] == sum(not row["read"] for row in full)
    assert value["renewalCount"] == 5
    assert value["renewals"] == [row for row in full if row["kind"] == "renewal"][:3]
    assert value["identity"]["user"]["id"] == str(graph["owner_id"])
    with domain_db.transaction() as session:
        purchase, slots, preferences, bookings = purchase_parts(graph)
        add_purchase(
            session,
            purchase,
            slots,
            preferences,
            bookings,
            expected_client_version=graph["client_version"],
        )
    renewed = api.get("/api/portal/summary").json()
    assert renewed["renewalCount"] == 0
    assert renewed["renewals"] == []
    assert renewed["unread"] >= value["unread"]


def test_home_preview_prioritizes_unread_and_bounds_real_database_work(api, domain_db, graph):
    with domain_db.transaction() as session:
        for index in range(6):
            row = Message(
                kind="renewal",
                title=f"Renewal {index}",
                body="Two sessions left",
                client_id=graph["client_id"],
                purchase_id=graph["purchase_id"],
                actor_id=graph["owner_id"],
                actor_name="Owner",
            )
            session.add(row)
            session.flush()
            session.add(MessageReceipt(message_id=row.id, user_id=graph["owner_id"]))
    full = api.get("/api/messages").json()
    for row in full[:3]:
        assert mark(api, row["id"]).status_code == 200
    full = api.get("/api/messages").json()
    expected = sorted(
        full,
        key=lambda row: (
            row["read"],
            -datetime.fromisoformat(row["readAt"] or row["createdAt"]).timestamp(),
            -datetime.fromisoformat(row["createdAt"]).timestamp(),
            row["id"],
        ),
    )[:3]
    statements = []

    def capture(_connection, _cursor, statement, _parameters, _context, _many):
        statements.append(statement)

    event.listen(domain_db.engine, "before_cursor_execute", capture)
    try:
        response = api.get("/api/portal/summary")
    finally:
        event.remove(domain_db.engine, "before_cursor_execute", capture)
    assert response.status_code == 200, response.text
    assert response.json()["renewals"] == expected
    business = [statement for statement in statements if "FROM messages" in statement]
    assert len(business) == 2
    print(
        {
            "home_summary_business_statements": len(business),
            "total_statements_including_auth": len(statements),
            "rows_projected": len(response.json()["renewals"]),
        }
    )


@pytest.mark.parametrize("open_session", [False, True])
def test_direct_notice_links_use_current_authority_without_calendar_membership(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito, open_session
):
    client_id, booking_id, earlier_id = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        transfer = notice(
            session,
            graph,
            kind="session_transfer",
            session_id=booking_id,
            client_id=client_id,
            trainer_id=earlier_id,
        )
        if open_session:
            booking = session.get(TrainingSession, graph["session_id"])
            booking.schedule_state = "open"
            booking.training_date = booking.starts_at = booking.ends_at = booking.session_number = (
                booking.schedule_slot_id
            ) = None
        identity = notice(
            session, graph, [graph["owner_id"], graph["user_id"]], session_id=graph["session_id"]
        )
    original = api.get("/api/portal/inbox", params={"subject": transfer})
    assert original.status_code == 200, original.text
    assert [link["id"] for link in original.json()["context"]["links"]] == [
        str(booking_id),
        str(client_id),
        str(earlier_id),
    ]
    owner = api.get("/api/portal/inbox", params={"subject": identity})
    assert owner.status_code == 200, owner.text
    if open_session:
        assert any(
            "Date/time not set" in link["label"] for link in owner.json()["context"]["links"]
        )
    assert any(
        link["type"] == "session" and link["id"] == str(graph["session_id"])
        for link in owner.json()["context"]["links"]
    )
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    trainer = api.get("/api/portal/inbox", params={"subject": identity})
    assert trainer.status_code == 200, trainer.text
    assert any(
        link["type"] == "session" and link["id"] == str(graph["session_id"])
        for link in trainer.json()["context"]["links"]
    )
