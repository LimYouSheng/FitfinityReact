"""Real HTTP/PostgreSQL directory scope, purchase evidence and temporary cover access."""

from datetime import datetime
from uuid import UUID, uuid4

import pytest
from sqlalchemy import event, func, select

from app.api import portal_initial
from app.auth.errors import AuthError
from app.authorization import Principal, session_record
from app.models.api import AssessmentAccess, ClientNoteAccess
from app.models.people import Client, ClientPerson, Trainer
from app.models.training import (
    CreditDebit,
    PackagePurchase,
    PackageTemplateRevision,
    TrainingSession,
)
from app.persistence import acknowledge, add_client, add_purchase
from tests.domain_fixtures import person, purchase_parts
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


def covered_session(db, graph):
    with db.transaction() as session:
        source = session.get(Trainer, graph["trainer_id"])
        other = Trainer(
            **{
                c.name: getattr(source, c.name)
                for c in Trainer.__table__.columns
                if c.name not in {"id", "user_id", "email", "created_at", "updated_at", "version"}
            }
        )
        other.email = "permanent@example.test"
        other.name = "Permanent Coach"
        session.add(other)
        session.flush()
        client = add_client(
            session,
            Client(kind="couple", name="Covered Couple", trainer_id=other.id),
            [person("Person First"), person("Person Second")],
        )
        session.flush()
        purchase, slots, preferences, bookings = purchase_parts(
            {**graph, "trainer_id": other.id},
            graph["start_date"],
            client_id=client.id,
            stage="current",
        )
        add_purchase(
            session, purchase, slots, preferences, bookings, expected_client_version=client.version
        )
        session.flush()
        bookings[0].trainer_id = graph["trainer_id"]
        return client.id, bookings[0].id, other.id


def test_directory_uses_purchased_terms_and_real_credit_evidence(api, domain_db, graph):
    with domain_db.transaction() as session:
        row = session.get(TrainingSession, graph["session_id"])
        acknowledge(session, row.id, row.version, graph["owner_id"], method="late_no_show")
        p = session.scalar(select(ClientPerson).where(ClientPerson.client_id == graph["client_id"]))
        p.health_notes = "private historical health"
        session.add(
            PackageTemplateRevision(
                template_id=graph["template_id"],
                revision=2,
                name="Changed template",
                total_sessions=24,
                validity_days=180,
                actor_id=graph["owner_id"],
                actor_name="Owner Original",
            )
        )
    response = api.get("/api/directory")
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["viewerId"] == str(graph["owner_id"]) and result["schemaVersion"] == 1
    client = result["clients"][0]
    assert client["people"][0]["emergency_name"] == "Contact One"
    purchase = client["purchases"][0]
    assert purchase["used"] == 1 and purchase["total_sessions"] == 2
    assert purchase["trainer_name"] == "Trainer One" and purchase["stage"] == "current"
    assert len(purchase["schedule"]) == 1
    assert result["trainers"][0]["peak_rate_cents"] == 8000
    assert result["packages"][0]["validity_days"] == 180
    assert result["packages"][0]["revision"] == 2 and result["packages"][0]["version"] == 1
    assert "private historical health" not in response.text and "health_notes" not in response.text
    assert "assessments" not in response.text
    assert response.headers["cache-control"] == "no-store"
    assert purchase["fully_used_at"] is None
    with domain_db.transaction() as session:
        second = session.scalar(
            select(TrainingSession).where(
                TrainingSession.purchase_id == graph["purchase_id"],
                TrainingSession.id != graph["session_id"],
            )
        )
        acknowledge(session, second.id, second.version, graph["owner_id"], method="late_no_show")
        completed_at = session.scalar(
            select(func.max(CreditDebit.created_at)).where(
                CreditDebit.purchase_id == graph["purchase_id"]
            )
        )
    final = api.get("/api/directory").json()["clients"][0]["purchases"][0]
    assert final["used"] == final["total_sessions"] == 2
    assert datetime.fromisoformat(final["fully_used_at"]) == completed_at
    assert (
        api.get("/api/directory").json()["clients"][0]["purchases"][0]["fully_used_at"]
        == final["fully_used_at"]
    )


def test_couple_people_and_client_without_purchase_remain_explicit(api, domain_db, graph):
    client_id, _, _ = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        empty = add_client(
            session,
            Client(kind="individual", name="No Purchase", trainer_id=graph["trainer_id"]),
            [person("No Purchase")],
        )
        empty_id = empty.id
    clients = {c["id"]: c for c in api.get("/api/directory").json()["clients"]}
    assert [p["name"] for p in clients[str(client_id)]["people"]] == [
        "Person First",
        "Person Second",
    ]
    assert clients[str(empty_id)]["purchases"] == []


def test_directory_follows_current_permanent_relationship_only(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    client_id, session_id, _ = covered_session(domain_db, graph)
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    result = api.get("/api/directory?role=owner").json()
    assert result["viewerId"] == str(graph["user_id"])
    assert [c["id"] for c in result["clients"]] == [str(graph["client_id"])]
    assert [t["id"] for t in result["trainers"]] == [str(graph["trainer_id"])]
    assert result["packages"] == []
    assert api.get(f"/api/clients/{client_id}").status_code == 404
    assert api.get(f"/api/sessions/{session_id}").status_code == 200
    limited = api.get(f"/api/sessions/{session_id}/client")
    assert limited.status_code == 200
    assert set(limited.json()) == {"session_id", "client_id", "name", "kind", "person_names"}
    assert limited.json()["person_names"] == ["Person First", "Person Second"]


def test_completion_ends_temporary_client_access_but_keeps_both_trainers_history(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    client_id, session_id, original_id = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        row = session.get(TrainingSession, session_id)
        acknowledge(session, row.id, row.version, graph["user_id"], method="late_no_show")
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert (
        api.get(
            "/api/portal/directory", params={"resource": "clients", "subject": str(client_id)}
        ).status_code
        == 404
    )
    assert api.get(f"/api/sessions/{session_id}/client").status_code == 404
    assert api.get(f"/api/clients/{client_id}").status_code == 404
    assert api.get(f"/api/sessions/{session_id}").json()["status"] == "completed"
    for trainer_id in [graph["trainer_id"], original_id]:
        principal = Principal(graph["user_id"], "Coach", "trainer", trainer_id)
        with domain_db.transaction() as session:
            assert session_record(session, principal, session_id).status == "completed"
        with pytest.raises(AuthError), domain_db.transaction() as session:
            session_record(session, principal, session_id, write=True)


def test_original_trainer_can_read_cover_but_not_mutate_it_and_guessed_ids_are_hidden(
    api, domain_db, graph
):
    covered_id, session_id, original_id = covered_session(domain_db, graph)
    projected = api.get(
        "/api/portal/directory", params={"resource": "clients", "subject": str(covered_id)}
    )
    assert projected.status_code == 200, projected.text
    assert projected.json()["value"]["clients"][0]["purchases"][0]["has_unfinished_cover"]
    principal = Principal(graph["user_id"], "Original", "trainer", original_id)
    with domain_db.transaction() as session:
        assert session_record(session, principal, session_id)
    with pytest.raises(AuthError), domain_db.transaction() as session:
        session_record(session, principal, session_id, write=True)
    assert api.get(f"/api/sessions/{uuid4()}/client").status_code == 404


def test_directory_does_not_load_assessment_answers_or_manufacture_other_domains(api):
    data = api.get("/api/directory").json()
    assert set(data) == {
        "readCaching",
        "schemaVersion",
        "viewerId",
        "serverAt",
        "businessDate",
        "currentPayCycle",
        "timeZone",
        "clients",
        "trainers",
        "packages",
        "packagePolicy",
        "trainerApprovalWrites",
        "trainerRateWrites",
        "trainerEmailWrites",
        "trainerEmailCorrections",
        "trainerPersonalWrites",
        "trainerReactivationWrites",
        "trainerProfilePolicy",
        "clientCreation",
        "sessionReads",
        "sessionBookingWrites",
        "sessionPostponementWrites",
        "sessionPlanWrites",
        "sessionOutcomeWrites",
        "sessionSummaryWrites",
        "sessionAcknowledgementWrites",
        "progressReportWrites",
        "remunerationWorkflows",
        "exerciseLibraryWorkflows",
        "sessionChangeWrites",
        "clientWeeklyScheduleWrites",
        "trainerDeactivationWrites",
        "clientAssignmentWrites",
        "trainerCreation",
        "trainerOnboardingPolicy",
        "clientRenewalWrites",
        "packageReactivationWrites",
        "packageActionWrites",
        "sessionMediaWorkflows",
        "sessionUndoWrites",
        "clientAssessmentWorkflows",
        "canExchangeHealthForms",
        "contentWorkflows",
        "personalMessages",
        "renewalDismissalWrites",
        "requestCancellationWrites",
        "requestResolutionWrites",
        "trainerAvailabilityWrites",
        "clientDeactivationWrites",
        "clientReactivationWrites",
        "clientOnboardingPolicy",
        "clientPersonalWrites",
        "clientNoteWrites",
    }
    assert data["packagePolicy"] == {"minimum": 1, "maximum": 365, "sessions": 12, "days": 90}
    business_date = datetime.fromisoformat(data["businessDate"])
    cycle_year, cycle_month = business_date.year, business_date.month
    if business_date.day > 15:
        cycle_month += 1
        if cycle_month == 13:
            cycle_year, cycle_month = cycle_year + 1, 1
    assert data["currentPayCycle"] == f"{cycle_year:04d}-{cycle_month:02d}"
    assert data["sessionUndoWrites"] is False
    assert data["sessionMediaWorkflows"] is True
    assert data["packageActionWrites"] is True
    assert data["sessionChangeWrites"] is True
    assert data["sessionPlanWrites"] is True
    assert data["sessionOutcomeWrites"] is True
    assert data["sessionSummaryWrites"] is True
    assert data["sessionAcknowledgementWrites"] is True
    assert data["progressReportWrites"] is True
    assert data["remunerationWorkflows"] is True
    assert data["trainerApprovalWrites"] is True
    assert data["trainerCreation"] is True
    assert data["trainerOnboardingPolicy"] == {
        "availability": {"from": "18:00", "to": "19:00"},
        "approvalDefaults": {
            "addClient": True,
            "availability": False,
            "sessionTime": False,
            "trainerReassignment": False,
            "fixedWeeklySchedule": False,
            "managePackages": True,
            "healthFormExchange": True,
        },
        "trainerRates": {"peak": 80, "offPeak": 55},
    }
    assert data["trainerRateWrites"] is True
    assert data["trainerEmailWrites"] is True
    assert data["trainerPersonalWrites"] is True
    assert data["trainerProfilePolicy"] == {
        "defaultCountryCode": "+65",
        "trainerTypes": ["Strength & Conditioning", "Personal Trainer"],
    }
    assert data["clientPersonalWrites"] is True
    assert data["clientNoteWrites"] is True
    assert data["timeZone"] == "Asia/Singapore"
    assert all("health_notes" not in p for c in data["clients"] for p in c["people"])


def test_unrelated_trainer_cannot_read_session_or_limited_client(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    client_id, _, _ = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        foreign_id = session.scalar(
            select(TrainingSession.id).where(
                TrainingSession.client_id == client_id,
                TrainingSession.trainer_id != graph["trainer_id"],
            )
        )
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get(f"/api/sessions/{foreign_id}").status_code == 404
    assert api.get(f"/api/sessions/{foreign_id}/client").status_code == 404


def test_queued_purchases_are_read_from_database_in_date_order(api, domain_db, graph):
    with domain_db.transaction() as session:
        client = session.get(Client, graph["client_id"])
        purchase, slots, preferences, bookings = purchase_parts(graph)
        add_purchase(
            session, purchase, slots, preferences, bookings, expected_client_version=client.version
        )
        next_id = purchase.id
    rows = api.get("/api/directory").json()["clients"][0]["purchases"]
    assert [p["stage"] for p in rows] == ["current", "queued"]
    assert rows[1]["id"] == str(next_id) and rows[1]["used"] == 0


def test_directory_pages_are_bounded_and_detail_does_not_depend_on_page_membership(
    api, domain_db, graph
):
    with domain_db.transaction() as session:
        expected = {
            str(
                add_client(
                    session,
                    Client(
                        kind="individual",
                        name=f"Paged Client {index}",
                        trainer_id=graph["trainer_id"],
                    ),
                    [person(f"Paged person {index}")],
                ).id
            )
            for index in range(11)
        }
    for size, expected_status in ((400, 200), (401, 422)):
        response = api.get(
            "/api/portal/directory", params={"resource": "clients", "query": "A" * size}
        )
        assert response.status_code == expected_status
    params = {"resource": "clients", "query": "Paged Client"}
    first = api.get("/api/portal/directory", params=params)
    assert first.status_code == 200, first.text
    second = api.get("/api/portal/directory", params={**params, "page": 2})
    assert second.status_code == 200, second.text
    first, second = first.json(), second.json()
    same = api.get(
        "/api/portal/directory", params={**params, "page": 2, "query": "  Paged  \t Client "}
    ).json()
    assert same["value"]["clients"] == second["value"]["clients"]
    assert same["total"] == first["total"] == second["total"] == 11
    assert first["pageCount"] == 2
    assert len(first["value"]["clients"]) == 10
    assert len(second["value"]["clients"]) == 1
    assert {row["id"] for page in [first, second] for row in page["value"]["clients"]} == expected
    identity = second["value"]["clients"][0]["id"]
    detail = api.get("/api/portal/directory", params={"resource": "clients", "subject": identity})
    assert detail.status_code == 200, detail.text
    assert detail.json()["value"]["clients"] == second["value"]["clients"]
    assert api.get("/api/portal/directory", params={**params, "query": "%"}).json()["total"] == 0
    assert (
        api.get(
            "/api/portal/directory", params={"resource": "clients", "subject": str(uuid4())}
        ).status_code
        == 404
    )


def test_prepared_and_direct_profiles_agree_during_cover_before_own_package_begins(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    client_id, _, _ = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.can_add_client = True
        client = session.get(Client, client_id)
        purchase, slots, preferences, bookings = purchase_parts(graph, client_id=client_id)
        add_purchase(
            session, purchase, slots, preferences, bookings, expected_client_version=client.version
        )
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    route = "/api/portal/directory"
    direct = api.get(route, params={"resource": "clients", "subject": str(client_id)})
    assert direct.status_code == 200, direct.text
    scope = direct.json()["scope"]
    assert scope["temporaryCover"] and scope["coachingNotes"] and scope["personalWrite"]
    for response in (
        api.get(route, params={"resource": "clients", "prepare": True}),
        api.get("/api/portal/initial"),
    ):
        assert response.status_code == 200, response.text
        page = response.json().get("clients", response.json())
        matched = [row for row in page["prepared"] if row["profile"]["subject"] == str(client_id)]
        assert len(matched) == 1
        assert matched[0]["profile"]["scope"] == scope
        assert matched[0]["progress"] is not None
        assert matched[0]["notes"] is not None


def test_temporary_cover_has_read_only_profile_until_onward_transfer(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    from tests import test_client_deactivation_api as lifecycle
    from tests import test_package_actions as packages

    covered_client, booking, original = covered_session(domain_db, graph)
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.can_manage_packages = True
        trainer.can_add_client = True
        trainer.can_exchange_health_forms = True
        purchase = session.get(TrainingSession, booking).purchase_id
    # Legitimate Owner previews cannot be replayed by the covering Trainer.
    target = {**graph, "client_id": covered_client}
    deactivate = lifecycle.command(lifecycle.review(api, target))
    package = packages.review(api, target, purchase)
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    base = f"/api/clients/{covered_client}"
    assert api.get(f"{base}/deactivation").status_code == 403
    assert lifecycle.save(api, target, deactivate).status_code == 403
    action = f"{base}/purchases/{purchase}/action-review"
    for operation in ("deactivate", "delete_sessions"):
        assert api.get(action, params={"operation": operation}).status_code == 404
    for delete in (False, True):
        assert packages.save(api, target, package, delete=delete).status_code == 404
    with domain_db.transaction() as session:
        assert session.get(Client, covered_client).status == "active"
        assert session.get(PackagePurchase, purchase).status == "active"
        assert session.get(TrainingSession, booking).purchase_id == purchase
    response = api.get("/api/portal/directory", params={"resource": "clients"})
    assert response.status_code == 200, response.text
    assert str(covered_client) not in [row["id"] for row in response.json()["value"]["clients"]]
    initial = api.get("/api/portal/initial")
    assert initial.status_code == 200, initial.text
    assert str(covered_client) not in [
        row["profile"]["subject"] for row in initial.json()["clients"]["prepared"]
    ]
    profile = {"resource": "clients", "subject": str(covered_client)}
    viewed = api.get("/api/portal/directory", params=profile)
    assert viewed.status_code == 200, viewed.text
    scope = viewed.json()["scope"]
    assert scope["temporaryCover"] and scope["coachingNotes"] and not scope["personalWrite"]
    assert len(viewed.json()["value"]["clients"][0]["people"]) == 2
    paths = [
        f"/api/clients/{covered_client}/{part}"
        for part in ("notes", "assessment-records", "progress")
    ]
    for path in paths:
        assert api.get(path).status_code == 200, path
    from app.api import client_notes
    from app.authorization import assigned_client

    principal = Principal(graph["user_id"], "Coach", "trainer", graph["trainer_id"])
    for fn in (client_notes.record, assigned_client):
        with pytest.raises(AuthError), domain_db.transaction() as session:
            fn(session, principal, covered_client, write=True)
    with domain_db.transaction() as session:
        session.get(TrainingSession, booking).trainer_id = original
    assert (
        api.get(
            "/api/portal/directory", params={**profile, "revision": viewed.json()["revision"]}
        ).status_code
        == 404
    )
    for path in [*paths, f"/api/sessions/{booking}/details"]:
        assert api.get(path).status_code == 404, path
    trainers = api.get("/api/portal/directory", params={"resource": "trainers"})
    assert trainers.status_code == 200, trainers.text
    assert [row["id"] for row in trainers.json()["value"]["trainers"]] == [str(graph["trainer_id"])]


def test_access_expires_between_provider_check_and_portal_lock(api, auth_service, monkeypatch):
    verify = auth_service.verified_credentials

    def cross_expiry(*args, **kwargs):
        record, claims = verify(*args, **kwargs)
        patch.setattr(auth_service, "clock", lambda: record.access_expires_at)
        return record, claims

    with monkeypatch.context() as patch:
        patch.setattr(auth_service, "verified_credentials", cross_expiry)
        response = api.get("/api/portal/context")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "TOKEN_EXPIRED"
    assert api.get("/auth/session").status_code == 200
    assert api.post("/auth/refresh", json={}).status_code == 200
    assert api.get("/api/portal/context").status_code == 200


def test_portal_context_has_no_entity_collections_and_keeps_bound_owner_policy(api, graph):
    response = api.get("/api/portal/context")
    assert response.status_code == 200, response.text
    value = response.json()
    assert "adminContact" not in value
    assert value["identity"]["user"]["id"] == str(graph["owner_id"])
    assert value["canAddClient"] is True
    assert value["remunerationWorkflows"] is True
    assert value["readCaching"] is True
    assert not {"clients", "trainers", "packages", "purchases", "sessions"} & set(value)
    assert value["timeZone"] == "Asia/Singapore"
    assert len(response.content) < 5000
    assert api.get("/api/portal/context", headers={"X-CSRF-Token": "f" * 64}).status_code == 403


def test_portal_context_uses_current_own_trainer_add_client_grant(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get("/api/portal/context").json()["canAddClient"] is False
    with domain_db.transaction() as session:
        session.get(Trainer, graph["trainer_id"]).can_add_client = True
    value = api.get("/api/portal/context").json()
    assert value["canAddClient"] is True
    assert "adminContact" not in value
    assert value["identity"]["user"]["trainerId"] == str(graph["trainer_id"])
    assert "trainerRates" not in value["trainerOnboardingPolicy"]


def test_direct_directory_revalidates_full_values_and_separate_authority(api, domain_db, graph):
    params = {"resource": "clients", "subject": str(graph["client_id"])}
    first = api.get("/api/portal/directory", params=params)
    assert first.status_code == 200, first.text
    original = first.json()
    assert original["scope"]["coachingNotes"] is True
    conditional = {**params, "revision": original["revision"]}
    unchanged = api.get("/api/portal/directory", params=conditional).json()
    assert unchanged["unchanged"] is True
    assert unchanged["value"] is None
    with domain_db.transaction() as session:
        client = session.get(Client, graph["client_id"])
        client.name = "Changed ordinary value"
    changed = api.get("/api/portal/directory", params=conditional).json()
    assert changed["unchanged"] is False
    assert changed["revision"] != original["revision"]
    assert changed["scope"]["authority"] == original["scope"]["authority"]
    assert changed["value"]["clients"][0]["name"] == "Changed ordinary value"
    from tests.test_client_deactivation_api import command, review, save

    deactivated = save(api, graph, command(review(api, graph)))
    assert deactivated.status_code == 200, deactivated.text
    revoked = api.get(
        "/api/portal/directory", params={**params, "revision": changed["revision"]}
    ).json()
    assert revoked["unchanged"] is False
    assert revoked["scope"]["personalWrite"] is False
    assert revoked["scope"]["authority"] != changed["scope"]["authority"]


@pytest.mark.parametrize(
    "grant",
    [
        "approve_availability",
        "approve_session_time",
        "approve_session_trainer",
        "approve_weekly_schedule",
        "can_add_client",
        "can_manage_packages",
        "can_exchange_health_forms",
    ],
)
def test_trainer_detail_revalidates_changed_approval_authority(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito, grant
):
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    params = {"resource": "trainers", "subject": str(graph["trainer_id"])}
    first = api.get("/api/portal/directory", params=params)
    assert first.status_code == 200, first.text
    original = first.json()
    assert original["scope"]["ownAvailability"] is True
    assert original["scope"]["personalWrite"] is True
    assert original["scope"]["personalNameWrite"] is False
    assert original["identity"]["user"]["selfProfileAuthority"] == original["scope"]["authority"]
    assert api.get("/me").json()["user"]["selfProfileAuthority"] == original["scope"]["authority"]
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.qualifications = "Ordinary updated qualifications"
    changed = api.get(
        "/api/portal/directory", params={**params, "revision": original["revision"]}
    ).json()
    assert changed["unchanged"] is False
    assert changed["scope"]["authority"] == original["scope"]["authority"]
    assert api.get("/me").json()["user"]["selfProfileAuthority"] == original["scope"]["authority"]
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        setattr(trainer, grant, not getattr(trainer, grant))
    authority = api.get(
        "/api/portal/directory", params={**params, "revision": changed["revision"]}
    ).json()
    assert authority["unchanged"] is False
    assert authority["revision"] != changed["revision"]
    assert authority["scope"]["authority"] != changed["scope"]["authority"]
    assert api.get("/me").json()["user"]["selfProfileAuthority"] == authority["scope"]["authority"]


@pytest.mark.parametrize("role", ["owner", "admin"])
def test_direct_trainer_grants_match_manager_inactive_edit_rules(
    api, invitations, domain_db, graph, auth_service, auth_settings, fake_cognito, role
):
    if role == "admin":
        identity = create_admin(api).json()["id"]
        login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    params = {"resource": "trainers", "subject": str(graph["trainer_id"])}
    original = api.get("/api/portal/directory", params=params).json()
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.can_manage_packages = not trainer.can_manage_packages
        trainer.version += 1
    changed = api.get(
        "/api/portal/directory", params={**params, "revision": original["revision"]}
    ).json()
    assert changed["unchanged"] is False
    assert changed["revision"] != original["revision"]
    assert changed["scope"] == original["scope"]
    with domain_db.transaction() as session:
        session.get(Trainer, graph["trainer_id"]).status = "inactive"
    response = api.get(
        "/api/portal/directory",
        params={"resource": "trainers", "subject": str(graph["trainer_id"])},
    )
    assert response.status_code == 200, response.text
    assert response.json()["scope"]["personalWrite"] is True
    assert response.json()["scope"]["personalNameWrite"] is True
    assert response.json()["scope"]["rates"] is (role == "owner")
    assert response.json()["scope"]["authority"] != original["scope"]["authority"]


def test_directory_pages_sort_names_before_limiting_and_keep_hydrated_order(api, domain_db, graph):
    names = [f"Alphabet {number:02}" for number in range(12)]
    with domain_db.transaction() as session:
        for index, name in enumerate(reversed(names)):
            add_client(
                session,
                Client(
                    id=UUID(f"20000000-0000-4000-8000-{index:012}"),
                    kind="individual",
                    name=name,
                    trainer_id=graph["trainer_id"],
                ),
                [person(name)],
            )
    pages = [
        api.get(
            "/api/portal/directory",
            params={
                "resource": "clients",
                "query": "Alphabet",
                "page": page,
            },
        )
        for page in [1, 2]
    ]
    assert all(response.status_code == 200 for response in pages)
    subject = pages[1].json()["value"]["clients"][0]["id"]
    located = api.get(
        "/api/portal/directory",
        params={"resource": "clients", "query": "Alphabet", "locate": subject},
    ).json()
    assert located["page"] == 2
    assert located["value"]["clients"] == pages[1].json()["value"]["clients"]
    assert [[row["name"] for row in response.json()["value"]["clients"]] for response in pages] == [
        names[:10],
        names[10:],
    ]


def test_assigned_client_filter_is_manager_only_but_current_cover_can_open_subject(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    covered_client, _, _ = covered_session(domain_db, graph)
    params = {"resource": "clients", "trainer": str(graph["trainer_id"]), "assigned": "true"}
    response = api.get("/api/portal/directory", params=params)
    assert response.status_code == 200, response.text
    rows = response.json()["value"]["clients"]
    assert {str(graph["client_id"]), str(covered_client)} <= {row["id"] for row in rows}
    assert response.json()["trainerChoices"] == []
    trainers = api.get(
        "/api/portal/directory", params={"resource": "trainers", "query": " Trainer \t One "}
    ).json()
    assert [row["id"] for row in trainers["value"]["trainers"]] == [str(graph["trainer_id"])]
    assigned = api.get(
        "/api/portal/directory", params={**params, "query": "  Client  \tOne "}
    ).json()
    assert [row["id"] for row in assigned["value"]["clients"]] == [str(graph["client_id"])]
    for invalid in (-1, 8, "two"):
        response = api.get("/api/portal/directory", params={**params, "frequency": invalid})
        assert response.status_code == 422
    for frequency in range(1, 8):
        filtered = api.get("/api/portal/directory", params={**params, "frequency": frequency})
        assert filtered.status_code == 200, filtered.text
        assert filtered.json()["frequency"] == frequency
        matches = [row["id"] for row in filtered.json()["value"]["clients"]]
        assert str(covered_client) not in matches
        assert matches.count(str(graph["client_id"])) == (1 if frequency == 1 else 0)
    regular = api.get(
        "/api/portal/directory", params={"resource": "clients", "trainer": str(graph["trainer_id"])}
    )
    assert str(covered_client) not in {row["id"] for row in regular.json()["value"]["clients"]}
    with domain_db.transaction() as session:
        person_row = session.scalar(
            select(ClientPerson).where(
                ClientPerson.client_id == covered_client, ClientPerson.position == 1
            )
        )
        person_row.email = "assigned-search@example.test"
    searched = api.get(
        "/api/portal/directory", params={**params, "query": "assigned-search@example.test"}
    )
    assert searched.status_code == 200, searched.text
    assert [row["id"] for row in searched.json()["value"]["clients"]] == [str(covered_client)]
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get("/api/portal/directory", params=params).status_code == 403
    direct = api.get(
        "/api/portal/directory", params={"resource": "clients", "subject": str(covered_client)}
    )
    assert direct.status_code == 200, direct.text
    assert direct.json()["scope"]["temporaryCover"] is True


@pytest.mark.parametrize("role", ["owner", "admin", "trainer"])
def test_initial_rosters_match_direct_authorized_reads(
    api, invitations, domain_db, graph, auth_service, auth_settings, fake_cognito, role
):
    if role == "admin":
        identity = create_admin(api).json()["id"]
        login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    if role == "trainer":
        trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)

    def get(path, **query):
        response = api.get(path, params=query)
        assert response.status_code == 200, response.text
        return response.json()

    def compare_page(page, direct):
        for row in (page, direct):
            row["value"].pop("serverAt")
        assert page == direct

    statements = []

    def record_sql(_conn, _cursor, sql, *_):
        statements.append(sql)

    event.listen(domain_db.engine, "before_cursor_execute", record_sql)
    try:
        initial = get("/api/portal/initial")
    finally:
        event.remove(domain_db.engine, "before_cursor_execute", record_sql)
    assert 0 < len(statements) <= {"owner": 49, "admin": 50, "trainer": 45}[role]
    assert not any("INSERT INTO auth_accounts" in sql for sql in statements)
    assert initial["inbox"]["observedAt"] == initial["summary"]["observedAt"]
    for key in ("summary", "inbox"):
        direct = get(f"/api/portal/{key}")
        assert initial[key] == {**direct, "observedAt": initial[key]["observedAt"]}
    assert len(initial["weeks"]) == 4
    for week in initial["weeks"]:
        assert week == get(
            "/api/portal/view", view="calendar", start=week["start"], end=week["end"]
        )
    assert api.get("/api/portal/initial", headers={"X-CSRF-Token": "f" * 64}).status_code == 403
    assert initial["email"] == get("/auth/email-change")
    if role == "trainer":
        assert initial["content"] is None
        assert initial["contentDetails"] == []
    assert initial["sessions"] == get("/api/portal/sessions", prepare=True)
    assert (initial["profile"] is not None) == (role == "owner")
    assert (initial["admins"] is not None) == (role == "owner")
    assert (initial["approvals"] is not None) == (role != "trainer")
    sessions = get("/api/portal/sessions", period="all", prepare=True)
    assert sessions["details"]
    assert [item["id"] for item in sessions["value"]["sessions"]] == [
        detail["subject"] for detail in sessions["details"]
    ]
    for detail in sessions["details"]:
        assert detail == get("/api/portal/view", view="session", subject=detail["subject"])
    route = "/api/portal/directory"
    for resource in ("clients", "trainers"):
        response = get(route, resource=resource, prepare=True)
        assert response["prepared"]
        assert [r["profile"]["subject"] for r in initial[resource]["prepared"]] == [
            r["profile"]["subject"] for r in response["prepared"]
        ]
        for record in response["prepared"]:
            profile = record["profile"]
            key = profile["subject"]
            compare_page(profile, get(route, resource=resource, subject=key))
            if resource == "trainers":
                if role == "trainer":
                    assert record["assigned"] is None and record["email"] is None
                    continue
                compare_page(
                    record["assigned"], get(route, resource="clients", trainer=key, assigned=True)
                )
                assert record["email"] == get(f"/api/trainers/{key}/email-change")
            else:
                if profile["scope"]["coachingNotes"]:
                    assert record["notes"] == get(f"/api/clients/{key}/notes")
                    assert record["progress"] == get(
                        f"/api/clients/{key}/progress", include_counts=True
                    )
                else:
                    assert record["notes"] is None and record["progress"] is None
                if role != "trainer":
                    assert record["assessments"] == get(f"/api/clients/{key}/assessment-records")
                else:
                    assert record["assessments"] is None
                for page in record["sessions"]:
                    assert page == get("/api/portal/sessions", client=key, period=page["period"])
    assert (
        api.get(route, params={"resource": "clients", "prepare": True, "page": 2}).status_code
        == 422
    )


def test_preparing_ten_clients_keeps_the_one_client_statement_budget(api, domain_db, graph):
    def measure(size):
        count = 0

        def capture(*_):
            nonlocal count
            count += 1

        event.listen(domain_db.engine, "before_cursor_execute", capture)
        try:
            response = api.get(
                "/api/portal/directory", params={"resource": "clients", "prepare": True}
            )
        finally:
            event.remove(domain_db.engine, "before_cursor_execute", capture)
        assert response.status_code == 200, response.text
        assert len(response.json()["prepared"]) == size
        return count

    single = measure(1)
    with domain_db.transaction() as session:
        for i in range(9):
            name = f"Additional client {i}"
            add_client(
                session,
                Client(kind="individual", name=name, trainer_id=graph["trainer_id"]),
                [person(name)],
            )
    assert 0 < measure(10) <= single <= 23


def test_oversize_initial_read_rolls_back_access_before_fallback(
    api, domain_db, graph, monkeypatch
):
    def counts():
        with domain_db.transaction() as session:
            return tuple(
                session.scalar(select(func.count()).select_from(model))
                for model in (AssessmentAccess, ClientNoteAccess)
            )

    before = counts()
    monkeypatch.setattr(portal_initial, "MAX_INITIAL_BYTES", 1)
    oversized = api.get("/api/portal/initial")
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "initial_capacity"
    assert counts() == before
    fallback = api.get("/api/portal/directory", params={"resource": "clients", "prepare": True})
    assert fallback.status_code == 200, fallback.text
    assert counts() == tuple(count + 1 for count in before)


@pytest.mark.parametrize("claim", ["iss", "sub", "auth_time"])
def test_initial_read_rejects_provider_identity_mismatch(api, auth_service, monkeypatch, claim):
    verify = auth_service.verified_credentials

    def mismatch(handle):
        record, claims = verify(handle)
        return record, {**claims, claim: 0 if claim == "auth_time" else "other"}

    monkeypatch.setattr(auth_service, "verified_credentials", mismatch)
    response = api.get("/api/portal/initial")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "SESSION_EXPIRED"


def test_initial_assignment_only_clients_get_no_private_tabs_or_extra_audits(api, domain_db, graph):
    with domain_db.transaction() as session:
        source = session.get(Trainer, graph["trainer_id"])
        other = Trainer(
            **{
                c.name: getattr(source, c.name)
                for c in Trainer.__table__.columns
                if c.name
                not in {"id", "user_id", "email", "created_at", "updated_at", "version", "name"}
            },
            name="Other Trainer",
            email="other-trainer@example.test",
        )
        session.add(other)
        session.flush()
        for i in range(9):
            name = f"First {i}"
            add_client(
                session, Client(kind="individual", name=name, trainer_id=source.id), [person(name)]
            )
        extra = add_client(
            session,
            Client(kind="individual", name="ZZZ", trainer_id=other.id),
            [person("Last Person")],
        )
        session.flush()
        extra_id, trainer_id = extra.id, other.id
    response = api.get("/api/portal/initial")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert len(payload["clients"]["prepared"]) == 10
    assert str(extra_id) not in [r["profile"]["subject"] for r in payload["clients"]["prepared"]]
    assert not payload["trainers"]["value"]["clients"]
    assigned = next(
        r["assigned"]
        for r in payload["trainers"]["prepared"]
        if r["profile"]["subject"] == str(trainer_id)
    )
    assert [row["id"] for row in assigned["value"]["clients"]] == [str(extra_id)]
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(ClientNoteAccess)) == 10
        assert session.scalar(select(func.count()).select_from(AssessmentAccess)) == 10


def test_activity_filters_and_last_attendance_share_real_credit_history(api, domain_db, graph):
    def count(status):
        response = api.get(
            "/api/portal/directory", params={"resource": "clients", "status": status}
        )
        assert response.status_code == 200, response.text
        return response.json()["total"]

    def summary():
        return api.get("/api/directory").json()["clients"][0]

    def detail():
        return api.get(f"/api/sessions/{graph['session_id']}/details").json()["client"]

    assert count("active") == 1 and count("inactive") == 0
    assert summary()["last_attended_at"] is None
    with domain_db.transaction() as session:
        row = session.get(TrainingSession, graph["session_id"])
        acknowledge(session, row.id, row.version, graph["owner_id"], method="late_no_show")
    assert summary()["last_attended_at"] is None
    assert not detail().get("inactiveFromPackages", False)
    with domain_db.transaction() as session:
        row = session.get(TrainingSession, graph["session_id"])
        start = datetime.combine(row.training_date, row.starts_at)
        acknowledge(
            session,
            row.id,
            row.version,
            graph["owner_id"],
            method="signature",
            signer_name="Client Original",
            strokes=[[{"x": 1, "y": 2}, {"x": 20, "y": 5}, {"x": 40, "y": 30}]],
        )
        second = session.get(TrainingSession, graph["second_session_id"])
        acknowledge(session, second.id, second.version, graph["owner_id"], method="late_no_show")
    assert count("active") == 0 and count("inactive") == 1
    assert summary()["status"] == "active"
    assert summary()["last_attended_at"] == start.isoformat() + "+08:00"
    assert detail()["inactiveFromPackages"]
    assert api.get("/api/session-calendar").json()["clients"][0]["inactiveFromPackages"]
    with domain_db.transaction() as session:
        client = session.get(Client, graph["client_id"])
        purchase, slots, preferences, bookings = purchase_parts(graph)
        add_purchase(
            session, purchase, slots, preferences, bookings, expected_client_version=client.version
        )
    assert count("active") == 1 and count("inactive") == 0
    assert not detail().get("inactiveFromPackages", False)
    assert summary()["last_attended_at"] == start.isoformat() + "+08:00"
