"""Real PostgreSQL bounded catalogue projections and selected-record authority."""

from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.training import Exercise, PackageTemplate, PackageTemplateRevision
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


def test_exercise_pages_search_full_description_without_returning_it(api, domain_db):
    with domain_db.transaction() as session:
        session.add_all(
            [
                Exercise(
                    name=f"Paged movement {index}",
                    category="Core",
                    description=f"Body detail   {index}",
                    status="active",
                )
                for index in range(12)
            ]
        )
    first = api.get("/api/portal/catalogue/exercises").json()
    second = api.get(
        "/api/portal/catalogue/exercises", params={"page": 2, "query": "Paged movement"}
    ).json()
    initial = api.get("/api/portal/initial")
    assert initial.status_code == 200, initial.text
    details = initial.json()["exerciseDetails"]
    assert [item["id"] for item in details] == [item["id"] for item in first["items"]]
    assert all(item["description"].startswith("Body detail") for item in details)
    assert first["total"] == 49 + 12
    assert second["total"] == 12
    assert len(first["items"]) == 10 and len(second["items"]) == 2
    assert all("description" not in row and "media" not in row for row in first["items"])
    subject = second["items"][0]["id"]
    located = api.get(
        "/api/portal/catalogue/exercises", params={"query": "Paged movement", "locate": subject}
    ).json()
    assert located["page"] == 2 and located["items"] == second["items"]
    direct = api.get("/api/portal/catalogue/exercises", params={"subject": subject})
    assert direct.status_code == 200, direct.text
    assert direct.json()["items"][0]["description"].startswith("Body detail")
    search = api.get("/api/portal/catalogue/exercises", params={"query": "Body detail 11"}).json()
    assert search["total"] == 1
    spaced = api.get(
        "/api/portal/catalogue/exercises", params={"query": " Body \tdetail  11 "}
    ).json()
    assert spaced["items"] == search["items"]
    assert (
        api.get("/api/portal/catalogue/exercises", params={"category": "Co\tre"}).status_code == 422
    )
    assert api.get("/api/portal/catalogue/exercises", params={"query": "%"}).json()["total"] == 0
    assert (
        api.get("/api/portal/catalogue/exercises", params={"subject": uuid4()}).status_code == 404
    )
    assert (
        api.get("/api/portal/catalogue/exercises", headers={"X-CSRF-Token": "f" * 64}).status_code
        == 403
    )


def test_package_pages_project_latest_terms_without_all_template_hydration(api, domain_db, graph):
    with domain_db.transaction() as session:
        for index in range(12):
            row = PackageTemplate(status="active")
            session.add(row)
            session.flush()
            session.add(
                PackageTemplateRevision(
                    template_id=row.id,
                    revision=1,
                    name=f"Paged package {index}",
                    total_sessions=12,
                    validity_days=90,
                    actor_id=graph["owner_id"],
                    actor_name="Owner",
                )
            )
    result = api.get("/api/portal/catalogue/packages", params={"query": "Paged package"})
    assert result.status_code == 200, result.text
    first = result.json()
    second = api.get(
        "/api/portal/catalogue/packages", params={"query": "Paged package", "page": 2}
    ).json()
    assert first["total"] == 12 and len(first["items"]) == 10 and len(second["items"]) == 2
    selected = api.get(
        "/api/portal/catalogue/packages",
        params={"query": "Paged package", "status": "active", "selection": True},
    ).json()
    expected_ids = sorted(row["id"] for row in first["items"] + second["items"])
    spaced = api.get(
        "/api/portal/catalogue/packages",
        params={"query": " Paged\t  package ", "status": "active", "selection": True},
    ).json()
    assert spaced["items"] == selected["items"]
    assert selected["selection"] is True
    assert [row["id"] for row in selected["items"]] == expected_ids[:10]
    assert api.get("/api/portal/catalogue/packages", params={"selection": True}).status_code == 422
    subject = second["items"][0]["id"]
    located = api.get(
        "/api/portal/catalogue/packages", params={"query": "Paged package", "locate": subject}
    ).json()
    assert located["page"] == 2 and located["items"] == second["items"]
    direct = api.get("/api/portal/catalogue/packages", params={"subject": subject})
    assert direct.status_code == 200 and direct.json()["items"][0]["revision"] == 1


def test_trainer_cannot_read_inactive_exercise_or_ungranted_package_options(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    with domain_db.transaction() as session:
        for starter in session.scalars(select(Exercise)):
            starter.status = "inactive"
        row = Exercise(name="Inactive selected exercise", category="Core", status="inactive")
        session.add(row)
        session.flush()
        identity = row.id
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get("/api/portal/catalogue/exercises").json()["total"] == 0
    assert (
        api.get("/api/portal/catalogue/exercises", params={"subject": identity}).status_code == 404
    )
    hidden = api.get("/api/portal/catalogue/exercises", params={"locate": identity}).json()
    assert hidden["page"] == 1 and hidden["total"] == 0 and hidden["items"] == []
    assert api.get("/api/portal/catalogue/packages").status_code == 403
    initial = api.get("/api/portal/initial")
    assert initial.status_code == 200, initial.text
    assert initial.json()["exerciseDetails"] == []
    assert initial.json()["packages"] is None
