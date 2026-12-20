"""Real PostgreSQL pay eligibility, immutable evidence, authority and competing approvals."""

from datetime import date, time
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select

from app.api import remuneration
from app.models.communications import Message
from app.models.evidence import RemunerationApproval, RemunerationLine
from app.models.people import Client, Trainer
from app.models.training import TrainingSession
from app.persistence import acknowledge, add_client, add_purchase
from tests.domain_fixtures import person, purchase_parts
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_core_schema import DRAWING
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


def complete(domain_db, graph, *, method="signature", both=True):
    with domain_db.transaction() as session:
        ids = [graph["session_id"], *([graph["second_session_id"]] if both else [])]
        for identity in ids:
            booking = session.get(TrainingSession, identity)
            acknowledge(
                session,
                identity,
                booking.version,
                graph["owner_id"],
                method=method,
                **({"signer_name": "Client", "strokes": DRAWING} if method == "signature" else {}),
            )
    return remuneration.cycle_for(graph["start_date"])


def detail(api, graph, key):
    response = api.get(f"/api/remuneration/{key}/{graph['trainer_id']}")
    assert response.status_code == 200, response.text
    return response.json()


def save(api, graph, key, viewed, request_key=None, **patch):
    return api.post(
        f"/api/remuneration/{key}/{graph['trainer_id']}/approval",
        headers={"Idempotency-Key": str(request_key or uuid4())},
        json={"revision": viewed["revision"], **patch},
    )


def test_approval_replays_once_and_retains_frozen_amounts_and_private_receipt(
    api, domain_db, graph
):
    key = complete(domain_db, graph)
    viewed = detail(api, graph, key)
    expected_rate = 8000 if graph["start_date"].weekday() >= 5 else 5500
    assert viewed["amountCents"] == expected_rate * 2
    assert viewed["sessions"] == 2 and viewed["minutes"] == 120
    request_key = uuid4()
    response = save(api, graph, key, viewed, request_key)
    assert response.status_code == 200, response.text
    assert save(api, graph, key, viewed, request_key).json() == response.json()
    assert api.get(f"/api/remuneration-approvals/{request_key}").json() == response.json()
    assert save(api, graph, key, viewed).status_code == 409
    assert save(api, graph, key, viewed, request_key, revision="0" * 64).status_code == 409
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(RemunerationApproval)) == 1
        assert session.scalar(select(func.count()).select_from(RemunerationLine)) == 2
        assert (
            session.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.kind == "remuneration_approval")
            )
            == 1
        )
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.peak_rate_cents = trainer.off_peak_rate_cents = 10000
        trainer.name = "New display name"
        trainer.version += 1
    retained = detail(api, graph, key)
    notice = next(
        row for row in api.get("/api/messages").json() if row["kind"] == "remuneration_approval"
    )
    assert notice["title"] == "Remuneration approved · Trainer One"
    assert notice["body"].endswith("2 completed sessions\nApproved by Owner Original")
    assert "SGD" not in notice["body"]
    assert retained["status"] == "Approved" and retained["amountCents"] == expected_rate * 2
    assert retained["trainerName"] == "Trainer One" and retained["changed"] is False
    assert retained["current"]["amountCents"] == 20000
    from sqlalchemy.exc import DBAPIError

    with pytest.raises(DBAPIError), domain_db.transaction() as session:
        session.get(RemunerationApproval, request_key).amount_cents = 1


def test_no_show_receives_full_pay_zero_minutes_and_correction_flags_original_snapshot(
    api, domain_db, graph
):
    key = complete(domain_db, graph, method="late_no_show")
    viewed = detail(api, graph, key)
    assert viewed["sessions"] == 2 and viewed["minutes"] == 0 and viewed["amountCents"] > 0
    assert save(api, graph, key, viewed).status_code == 200
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        acknowledge(
            session,
            booking.id,
            booking.version,
            graph["owner_id"],
            method="signature",
            signer_name="Client",
            strokes=DRAWING,
        )
    retained = detail(api, graph, key)
    assert retained["minutes"] == 0 and retained["changed"] is True
    assert retained["current"]["minutes"] == 60
    assert retained["current"]["amountCents"] == retained["amountCents"]


def test_unfinished_sessions_block_until_frozen_but_completed_inactive_history_is_paid(
    api, domain_db, graph
):
    from tests.test_client_reactivation_review import deactivate

    key = complete(domain_db, graph, both=False)
    viewed = detail(api, graph, key)
    assert viewed["reviewCount"] == 1
    assert save(api, graph, key, viewed).status_code == 409
    deactivate(api, graph)
    frozen = detail(api, graph, key)
    assert frozen["reviewCount"] == 0 and frozen["sessions"] == frozen["totalSessions"] == 1
    assert save(api, graph, key, frozen).status_code == 200


def test_stale_rates_and_forged_financial_values_cannot_approve(api, domain_db, graph):
    key = complete(domain_db, graph)
    viewed = detail(api, graph, key)
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.off_peak_rate_cents += 100
        trainer.version += 1
    assert save(api, graph, key, viewed).status_code == 409
    assert save(api, graph, key, detail(api, graph, key), amountCents=0).status_code == 422
    assert save(api, graph, key, viewed, actorId=str(graph["owner_id"])).status_code == 422
    with domain_db.transaction() as session:
        assert session.scalar(select(RemunerationApproval)) is None


def test_receipt_and_notice_failures_roll_back_entire_approval(api, domain_db, graph, monkeypatch):
    key = complete(domain_db, graph)
    viewed = detail(api, graph, key)

    def fail(**kwargs):
        raise RuntimeError("Interrupted before notice")

    monkeypatch.setattr(remuneration, "Message", fail)
    request_key = uuid4()
    assert save(api, graph, key, viewed, request_key).status_code == 500
    assert api.get(f"/api/remuneration-approvals/{request_key}").status_code == 404
    with domain_db.transaction() as session:
        assert session.scalar(select(RemunerationApproval)) is None
        assert session.scalar(select(RemunerationLine)) is None


def test_trainer_reads_only_own_pay_and_never_approves_or_recovers_owner_receipts(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    from tests.test_staff_api import trainer_login

    key = complete(domain_db, graph)
    viewed = detail(api, graph, key)
    request_key = uuid4()
    assert save(api, graph, key, viewed, request_key).status_code == 200
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert detail(api, graph, key)["status"] == "Approved"
    views = api.get("/api/remuneration").json()
    assert all(
        record["trainerId"] == str(graph["trainer_id"])
        for view in views
        for record in view["trainers"]
    )
    bounded = api.get("/api/portal/remuneration", params={"cycle": key})
    assert bounded.status_code == 200, bounded.text
    assert [row["trainerId"] for row in bounded.json()["trainers"]] == [str(graph["trainer_id"])]
    assert api.get(f"/api/remuneration/{key}/{uuid4()}").status_code == 404
    assert save(api, graph, key, viewed).status_code == 403
    assert api.get(f"/api/remuneration-approvals/{request_key}").status_code == 403


def test_admin_pay_authority_is_opt_in_and_revocable(
    api, invitations, domain_db, graph, auth_service, auth_settings, fake_cognito
):
    key = complete(domain_db, graph)
    viewed = detail(api, graph, key)
    identity = create_admin(api).json()["id"]
    owner_cookies, owner_csrf = dict(api.cookies), api.headers["X-CSRF-Token"]
    claims, attributes = fake_cognito.claims, fake_cognito.user_changes

    def change_access(*, block_trainer_creation=False, **permissions):
        from tests.test_admin_management import change

        api.cookies.clear()
        api.cookies.update(owner_cookies)
        api.headers["X-CSRF-Token"] = owner_csrf
        fake_cognito.claims, fake_cognito.user_changes = claims, attributes
        before = api.get(f"/api/staff/admins/{identity}").json()
        access = {
            "trainerRates": False,
            "remuneration": False,
            "trainerGrants": False,
            "resetTrainerAuthenticators": False,
            **permissions,
        }
        body = {
            "expectedVersion": before["version"],
            "operation": "approvals",
            "approvalNeeded": {
                **before["approvalNeeded"],
                "trainerCreation": block_trainer_creation,
                "trainerDetails": block_trainer_creation,
                "trainerAssignment": True,
            },
            "dangerZone": access,
        }
        token = uuid4()
        result = change(api, identity, body, token)
        assert result.status_code == 200, result.text
        assert change(api, identity, body, token).json() == result.json()
        assert result.json()["dangerZone"] == access
        login_admin(api, auth_service, auth_settings, fake_cognito, identity)
        assert api.get("/me").json()["user"]["dangerZone"] == access
        assert change(api, identity, body).status_code == 403
        assert api.get("/api/staff/admins").status_code == 403

    login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    for path in (
        "/api/remuneration",
        "/api/portal/remuneration",
        "/api/portal/remuneration-cycles",
        f"/api/remuneration/{key}/{graph['trainer_id']}",
        f"/api/remuneration-approvals/{uuid4()}",
    ):
        assert api.get(path).status_code == 403
    assert save(api, graph, key, viewed).status_code == 403

    change_access(remuneration=True)
    assert api.get("/api/portal/context").json()["remunerationWorkflows"]
    assert api.get("/api/portal/remuneration").status_code == 200
    assert api.get("/api/portal/remuneration-cycles").status_code == 200
    assert "peak_rate_cents" not in api.get("/api/directory").json()["trainers"][0]
    assert detail(api, graph, key)["revision"] == viewed["revision"]
    token = uuid4()
    response = api.post(
        f"/api/remuneration/{key}/approval",
        headers={"Idempotency-Key": str(token)},
        json={"reviews": {str(graph["trainer_id"]): {"revision": viewed["revision"]}}},
    )
    assert response.status_code == 200, response.text
    receipt = f"/api/remuneration-batches/{token}"
    assert api.get(receipt).json() == response.json()
    from tests.test_trainer_approvals import CONTROLS, payload
    from tests.test_trainer_approvals import save as save_controls

    controls = {**CONTROLS, "addClient": True, "managePackages": True}
    trainer = api.get("/api/directory").json()["trainers"][0]
    grant = payload(expectedVersion=trainer["version"], approvalNeeded=controls)
    assert save_controls(api, graph, grant).status_code == 403
    old_cookies, csrf = dict(api.cookies), api.headers["X-CSRF-Token"]
    change_access(trainerRates=True)
    assert api.get(receipt).status_code == 403
    assert api.get("/api/remuneration").status_code == 403
    trainer = api.get("/api/directory").json()["trainers"][0]
    assert "peak_rate_cents" in trainer
    changed = api.post(
        f"/api/trainers/{graph['trainer_id']}/rates",
        json={"expectedVersion": trainer["version"], "rates": {"peak": 9900, "offPeak": 5700}},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert changed.status_code == 200, changed.text
    assert api.get("/api/directory").json()["trainers"][0]["peak_rate_cents"] == 9900
    from tests.test_admin_approvals import seed_historical_request
    from tests.test_trainer_creation import BODY, create

    change_access(trainerRates=True, trainerGrants=True, block_trainer_creation=True)
    proposal = {**BODY, "approvalNeeded": controls}
    assert create(api, proposal).status_code == 403
    assert api.get("/api/admin-requests").json() == []
    assert api.get("/api/portal/approvals").json()["items"] == []
    seed_historical_request(
        domain_db, identity, uuid4(), "trainer.create", "trainerCreation", proposal
    )
    request = api.get("/api/admin-requests").json()[0]
    assert request["body"]["body"]["rates"] == BODY["rates"]
    change_access(trainerGrants=True)
    assert "rates" not in api.get("/api/admin-requests").json()[0]["body"]["body"]
    assert "rates" not in api.get("/api/portal/approvals").json()["items"][0]["body"]["body"]
    assert create(api, proposal).status_code == 403
    assert api.get("/api/remuneration").status_code == 403
    grant["expectedVersion"] = changed.json()["version"]
    granted = save_controls(api, graph, grant)
    assert granted.status_code == 200, granted.text
    stored = api.get("/api/directory").json()["trainers"][0]
    assert stored["can_add_client"] and stored["can_manage_packages"]
    assert "peak_rate_cents" not in stored
    revoke = payload(expectedVersion=stored["version"], approvalNeeded=CONTROLS)
    assert save_controls(api, graph, revoke).status_code == 200
    stored = api.get("/api/directory").json()["trainers"][0]
    assert not stored["can_add_client"] and not stored["can_manage_packages"]
    api.cookies.clear()
    api.cookies.update(old_cookies)
    api.headers["X-CSRF-Token"] = csrf
    assert api.get("/api/remuneration").status_code == 401


@pytest.mark.parametrize("duplicate", [True, False])
def test_competing_connections_commit_one_approval_and_two_lines(
    api, domain_db, database_settings, graph, duplicate
):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import text

    from app.api.remuneration_schemas import ApprovePay
    from app.auth.errors import AuthError
    from app.authorization import Principal
    from app.database import Database

    key = complete(domain_db, graph)
    viewed = detail(api, graph, key)
    request_key, ready = uuid4(), Barrier(2)
    principal = Principal(graph["owner_id"], "Owner Original", "owner", None)
    replicas = [Database(database_settings), Database(database_settings)]

    def apply(pair):
        db, index = pair
        with db.transaction() as session:
            pid = session.scalar(text("SELECT pg_backend_pid()"))
            ready.wait(timeout=5)
            try:
                result = remuneration.approve(
                    session,
                    principal,
                    key,
                    graph["trainer_id"],
                    request_key if duplicate or index == 0 else uuid4(),
                    ApprovePay(revision=viewed["revision"]),
                )
                return pid, result.model_dump(mode="json")
            except AuthError as error:
                return pid, error.status

    try:
        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(apply, zip(replicas, [0, 1], strict=True)))
    finally:
        for db in replicas:
            db.close()
    assert len({r[0] for r in results}) == 2
    if duplicate:
        assert results[0][1] == results[1][1]
    else:
        assert sum(r[1] == 409 for r in results) == 1
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(RemunerationApproval)) == 1
        assert session.scalar(select(func.count()).select_from(RemunerationLine)) == 2


@pytest.mark.parametrize(
    "start,band",
    [
        (time(6, 29), "offPeak"),
        (time(6, 30), "peak"),
        (time(8, 29), "peak"),
        (time(8, 30), "offPeak"),
        (time(18), "peak"),
        (time(20, 29), "peak"),
        (time(20, 30), "offPeak"),
    ],
)
def test_start_time_band_has_exclusive_ends(start, band):
    assert remuneration.band_for(date(2026, 10, 19), start) == band
    assert remuneration.band_for(date(2026, 10, 18), start) == "peak"


def test_cycle_boundary_and_current_cycle_cannot_be_approved(api, graph):
    assert remuneration.cycle_for(date(2026, 10, 15)) == "2026-10"
    assert remuneration.cycle_for(date(2026, 10, 16)) == "2026-11"
    views = api.get("/api/remuneration").json()
    current = next(view for view in views if view["isCurrent"])
    viewed = detail(api, graph, current["key"])
    assert viewed["closed"] is False
    assert save(api, graph, current["key"], viewed).status_code == 409
    assert api.get(f"/api/remuneration/2026-13/{graph['trainer_id']}").status_code == 422


@pytest.mark.parametrize("method", ["signature", "late_no_show"])
def test_bounded_overview_matches_canonical_draft_and_frozen_detail(api, domain_db, graph, method):
    key = complete(domain_db, graph, method=method)
    canonical = detail(api, graph, key)
    from app.api.portal_pay import overview
    from app.authorization import Principal

    with domain_db.transaction() as session:
        overview(
            session,
            Principal(graph["owner_id"], "Owner", "owner", None),
            key,
            1,
            remuneration.today(session),
        )
    response = api.get("/api/portal/remuneration", params={"cycle": key})
    assert response.status_code == 200, response.text
    overview = response.json()
    row = next(row for row in overview["trainers"] if row["trainerId"] == str(graph["trainer_id"]))
    for name in [
        "trainerName",
        "sessions",
        "totalSessions",
        "minutes",
        "amountCents",
        "reviewCount",
        "status",
        "changed",
    ]:
        assert row[name] == canonical[name], name
    assert "rows" not in row and "revision" not in row
    assert overview["totals"]["amountCents"] == canonical["amountCents"]
    assert save(api, graph, key, canonical).status_code == 200
    frozen = detail(api, graph, key)
    response = api.get("/api/portal/remuneration", params={"cycle": key})
    assert response.status_code == 200, response.text
    row = next(
        row for row in response.json()["trainers"] if row["trainerId"] == str(graph["trainer_id"])
    )
    for name in [
        "trainerName",
        "sessions",
        "totalSessions",
        "minutes",
        "amountCents",
        "reviewCount",
        "status",
        "changed",
    ]:
        assert row[name] == frozen[name], name
    assert (
        api.get("/api/portal/remuneration", headers={"X-CSRF-Token": "f" * 64}).status_code == 403
    )


def test_overview_pages_keep_global_totals_and_relevant_inactive_trainers(api, domain_db, graph):
    key = complete(domain_db, graph)
    canonical = detail(api, graph, key)
    with domain_db.transaction() as session:
        earning = session.get(Trainer, graph["trainer_id"])
        earning.name = "Z earning inactive trainer"
        earning.status = "inactive"
        for index in range(12):
            session.add(
                Trainer(
                    name=f"A zero-session trainer {index:02}",
                    email=f"paged-pay-{index}@example.test",
                    phone_country_code="+65",
                    phone_number=f"800000{index:02}",
                    gender="Other",
                    trainer_type="Personal trainer",
                    peak_rate_cents=8000,
                    off_peak_rate_cents=5500,
                )
            )
    first = api.get("/api/portal/remuneration", params={"cycle": key})
    second = api.get("/api/portal/remuneration", params={"cycle": key, "page": 2})
    assert first.status_code == second.status_code == 200
    first, second = first.json(), second.json()
    assert len(first["trainers"]) == 10 and second["pageCount"] == 2
    clamped = api.get("/api/portal/remuneration", params={"cycle": key, "page": 999})
    assert clamped.status_code == 200 and clamped.json() == second
    assert (
        first["totals"]
        == second["totals"]
        == {
            "sessions": 2,
            "minutes": 120,
            "amountCents": canonical["amountCents"],
            "anyReview": False,
        }
    )
    assert all(row["amountCents"] == 0 for row in first["trainers"])
    assert any(row["trainerId"] == str(graph["trainer_id"]) for row in second["trainers"])
    assert not (
        {row["trainerId"] for row in first["trainers"]}
        & {row["trainerId"] for row in second["trainers"]}
    )


def test_cycle_filters_use_end_month_and_return_empty_pages(api, domain_db, graph):
    key = complete(domain_db, graph)
    year, month = key.split("-")
    path = "/api/portal/remuneration-cycles"
    history = api.get(path).json()
    assert year in history["years"]
    current = history["items"][0]["key"]
    status = "current" if key == current else "closed"
    params = dict(year=year, month=month, status=status, page=9)
    match = api.get(path, params=params).json()
    assert match["page"] == match["pageCount"] == match["total"] == 1
    assert [row["key"] for row in match["items"]] == [key]
    params["status"] = "closed" if status == "current" else "current"
    empty = api.get(path, params=params).json()
    assert empty["items"] == [] and empty["total"] == 0
    assert empty["page"] == empty["pageCount"] == 1
    assert history["years"] == match["years"] == empty["years"]
    assert api.get(path, params={"status": "current"}).json()["total"] == 1
    for bad in [{"month": "13"}, {"month": "00"}, {"year": "25"}, {"status": "ready"}]:
        assert api.get(path, params=bad).status_code == 422


def test_cycle_page_preserves_frozen_totals_without_loading_line_reports(api, domain_db, graph):
    key = complete(domain_db, graph)
    canonical = detail(api, graph, key)
    assert save(api, graph, key, canonical).status_code == 200
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.peak_rate_cents = trainer.off_peak_rate_cents = 99999
    response = api.get("/api/portal/remuneration-cycles")
    assert response.status_code == 200, response.text
    result = response.json()
    found = next(row for row in result["items"] if row["key"] == key)
    assert found["totals"] == {
        "sessions": canonical["sessions"],
        "minutes": canonical["minutes"],
        "amountCents": canonical["amountCents"],
        "anyReview": False,
    }
    assert "trainers" not in found
    assert result["items"][0]["isCurrent"] is True
    assert len(result["items"]) <= 10
    assert (
        api.get("/api/portal/remuneration-cycles", headers={"X-CSRF-Token": "f" * 64}).status_code
        == 403
    )


def test_cycle_overview_rejects_unrepresented_history(api, domain_db, graph):
    assert api.get("/api/portal/remuneration", params={"cycle": "2010-01"}).status_code == 404
    with domain_db.transaction() as session:
        for identity in [graph["session_id"], graph["second_session_id"]]:
            session.get(TrainingSession, identity).status = "cancelled"
    key = remuneration.cycle_for(graph["start_date"])
    assert api.get("/api/portal/remuneration", params={"cycle": key}).status_code == 404


def test_bounded_pay_rejects_unrepresentable_current_amount_even_with_frozen_approval(
    api, domain_db, graph
):
    key = complete(domain_db, graph)
    assert save(api, graph, key, detail(api, graph, key)).status_code == 200
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.peak_rate_cents = trainer.off_peak_rate_cents = 9007199254740991
    for path in [
        f"/api/remuneration/{key}/{graph['trainer_id']}",
        f"/api/portal/remuneration?cycle={key}",
        "/api/portal/remuneration-cycles",
    ]:
        response = api.get(path)
        assert response.status_code == 503, response.text
        assert response.json()["error"]["code"] == "pay_capacity"


def test_bounded_pay_matches_canonical_minutes_for_stored_second_precision(api, domain_db, graph):
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, graph["session_id"])
        booking.starts_at = time(10, 0, 59)
        booking.ends_at = time(11)
    key = complete(domain_db, graph)
    canonical = detail(api, graph, key)
    overview = api.get("/api/portal/remuneration", params={"cycle": key})
    history = api.get("/api/portal/remuneration-cycles")
    assert overview.status_code == history.status_code == 200
    assert overview.json()["totals"]["minutes"] == canonical["minutes"]
    cycle = next(row for row in history.json()["items"] if row["key"] == key)
    assert cycle["totals"]["minutes"] == canonical["minutes"]


def test_approved_overview_hash_comparison_excludes_signature_and_note_payloads(
    api, domain_db, graph
):
    key = complete(domain_db, graph)
    assert save(api, graph, key, detail(api, graph, key)).status_code == 200
    statements = []

    def capture(_connection, _cursor, statement, _parameters, _context, _many):
        statements.append(statement)

    event.listen(domain_db.engine, "before_cursor_execute", capture)
    try:
        response = api.get("/api/portal/remuneration", params={"cycle": key})
    finally:
        event.remove(domain_db.engine, "before_cursor_execute", capture)
    assert response.status_code == 200, response.text
    assert any("acknowledgements.id" in statement for statement in statements)
    assert all("acknowledgements.signature" not in statement for statement in statements)
    assert all("acknowledgements.note" not in statement for statement in statements)
    assert all("training_sessions.trainer_comments" not in statement for statement in statements)
    assert all("training_sessions.client_summary" not in statement for statement in statements)


def test_bounded_trainer_pay_excludes_foreign_earnings_and_foreign_only_cycles(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    from tests.test_staff_api import trainer_login

    key = complete(domain_db, graph)
    canonical = detail(api, graph, key)
    with domain_db.transaction() as session:
        foreign = Trainer(
            name="Foreign pay trainer",
            email="foreign-pay@example.test",
            phone_country_code="+65",
            phone_number="81234567",
            gender="Other",
            trainer_type="Strength",
            peak_rate_cents=36000,
            off_peak_rate_cents=36000,
        )
        session.add(foreign)
        session.flush()
        for start in [graph["start_date"], date(2010, 1, 16)]:
            client = add_client(
                session,
                Client(kind="individual", name=f"Foreign {start}", trainer_id=foreign.id),
                [person()],
            )
            foreign_graph = {**graph, "trainer_id": foreign.id, "client_id": client.id}
            purchase, slots, preferences, bookings = purchase_parts(
                foreign_graph, start, stage="current"
            )
            add_purchase(
                session,
                purchase,
                slots,
                preferences,
                bookings,
                expected_client_version=client.version,
            )
            for booking in bookings:
                acknowledge(
                    session,
                    booking.id,
                    booking.version,
                    graph["owner_id"],
                    method="signature",
                    signer_name="Client",
                    strokes=DRAWING,
                )
        foreign_id = foreign.id
    foreign_view = detail(api, {"trainer_id": foreign_id}, "2010-02")
    assert save(api, {"trainer_id": foreign_id}, "2010-02", foreign_view).status_code == 200
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    overview = api.get("/api/portal/remuneration", params={"cycle": key})
    history = api.get("/api/portal/remuneration-cycles")
    assert overview.status_code == history.status_code == 200
    assert overview.json()["totalTrainers"] == 1
    assert overview.json()["totals"]["amountCents"] == canonical["amountCents"]
    assert all(row["key"] != "2010-02" for row in history.json()["items"])
    assert "2010" not in history.json()["years"]
    private = api.get("/api/portal/remuneration-cycles?year=2010&month=02&status=closed")
    assert private.json()["total"] == 0
    assert (
        next(row for row in history.json()["items"] if row["key"] == key)["totals"]["amountCents"]
        == canonical["amountCents"]
    )
    assert api.get("/api/portal/remuneration", params={"cycle": "2010-02"}).status_code == 404


@pytest.mark.parametrize("graph", ["current_cycle"], indirect=True)
def test_current_cycle_batch_is_atomic_and_recoverable(api, domain_db, graph):
    key = complete(domain_db, graph, both=False)
    viewed = detail(api, graph, key)
    assert not viewed["closed"]
    request_key = uuid4()
    headers = {"Idempotency-Key": str(request_key)}
    path = f"/api/remuneration/{key}/approval"
    receipt = f"/api/remuneration-batches/{request_key}"
    body = {"reviews": {str(graph["trainer_id"]): {"revision": viewed["revision"]}}}
    wrong = {"reviews": {str(graph["trainer_id"]): {"revision": "0" * 64}}}
    assert api.post(path, json=wrong, headers=headers).status_code == 409
    assert api.get(receipt).status_code == 404
    result = api.post(path, json=body, headers=headers)
    assert result.status_code == 200, result.text
    assert len(result.json()) == 1
    assert api.get(receipt).json() == result.json()
    assert api.post(path, json=body, headers=headers).json() == result.json()
    assert api.post(path, json=wrong, headers=headers).status_code == 409
    approved = detail(api, graph, key)
    assert approved["status"] == "Approved" and not approved["closed"]
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(RemunerationApproval)) == 1
        assert session.scalar(select(func.count()).select_from(RemunerationLine)) == 1
    messages = [
        row for row in api.get("/api/messages").json() if row["kind"].startswith("remuneration")
    ]
    assert len(messages) == 1 and messages[0]["kind"] == "remuneration_batch"
    assert messages[0]["trainerId"] is None
    assert messages[0]["body"].endswith(
        "1 trainer · 1 completed session\nApproved by Owner Original"
    )
