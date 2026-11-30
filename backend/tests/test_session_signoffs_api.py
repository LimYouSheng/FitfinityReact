"""Prove independent signatures, current content and assigned-trainer authority over HTTP."""

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.session_signoffs import SessionSignoff
from app.models.training import CreditDebit
from tests.test_session_acknowledgements_api import review
from tests.test_session_acknowledgements_api import save as complete
from tests.test_session_outcomes_api import STROKES
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database


def sign(api, identity, viewed, kind, key=None, **patch):
    return api.post(
        f"/api/sessions/{identity}/sign-offs",
        json={
            "expected": viewed["expected"],
            "kind": kind,
            "signerName": "Client" if kind == "client" else "Trainer",
            "signature": STROKES,
            **patch,
        },
        headers={"Idempotency-Key": str(key or uuid4())},
    )


def test_only_assigned_trainer_can_sign_and_both_signatures_precede_credit(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    identity = graph["session_id"]
    viewed = review(api, identity)
    assert sign(api, identity, viewed, "trainer").status_code == 403
    assert complete(api, identity, viewed).status_code == 409
    client_key = uuid4()
    signed = sign(api, identity, viewed, "client", client_key)
    assert signed.status_code == 200, signed.text
    assert sign(api, identity, viewed, "client", client_key).json() == signed.json()
    assert api.get(f"/api/session-sign-offs/{client_key}").json() == signed.json()
    assert sign(api, identity, viewed, "client", client_key, signerName="Other").status_code == 409
    assert (
        complete(
            api, identity, viewed, method="signature", signerName="Client", signature=STROKES
        ).status_code
        == 409
    )
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get(f"/api/session-sign-offs/{client_key}").status_code == 404
    viewed = review(api, identity)
    result = sign(api, identity, viewed, "trainer")
    assert result.status_code == 200, result.text
    assert result.json()["recordedBy"] == str(graph["user_id"])
    assert {row["kind"] for row in review(api, identity)["signoffs"]} == {"client", "trainer"}
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 2
    result = complete(
        api, identity, viewed, method="signature", signerName="Client", signature=STROKES
    )
    assert result.status_code == 200, result.text
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 1


def test_content_change_requires_fresh_signatures_without_erasing_originals(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    identity = graph["session_id"]
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    viewed = review(api, identity)
    assert sign(api, identity, viewed, "trainer").status_code == 200
    assert sign(api, identity, viewed, "client").status_code == 200
    outcome = api.get(f"/api/sessions/{identity}/outcome-review").json()
    edited = api.post(
        f"/api/sessions/{identity}/outcome",
        json={"expected": outcome["expected"], "trainerComments": "Corrected", "measurements": []},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert edited.status_code == 200, edited.text
    assert sign(api, identity, viewed, "trainer").status_code == 409
    current = review(api, identity)
    assert current["signoffs"] == []
    assert complete(api, identity, current).status_code == 409
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 2
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0
    # Completion stays permanent while later outcome corrections can be signed afresh.
    for kind in ("trainer", "client"):
        assert sign(api, identity, current, kind).status_code == 200
    assert (
        complete(
            api, identity, current, method="signature", signerName="Client", signature=STROKES
        ).status_code
        == 200
    )
    outcome = api.get(f"/api/sessions/{identity}/outcome-review").json()
    edited = api.post(
        f"/api/sessions/{identity}/outcome",
        json={
            "expected": outcome["expected"],
            "trainerComments": "Correction after completion",
            "measurements": [],
        },
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert edited.status_code == 200, edited.text
    assert api.get(f"/api/sessions/{identity}/acknowledgement-review").status_code == 409
    reviewed = api.get(f"/api/sessions/{identity}/acknowledgement-review?signing=true")
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["previousMethod"] == "signature"
    assert reviewed.json()["signoffs"] == []
    for kind in ("trainer", "client"):
        assert sign(api, identity, reviewed.json(), kind).status_code == 200
    assert (
        complete(
            api,
            identity,
            reviewed.json(),
            method="signature",
            signerName="Client",
            signature=STROKES,
        ).status_code
        == 409
    )
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 6
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 1
