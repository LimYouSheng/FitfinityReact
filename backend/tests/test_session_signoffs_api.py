"""Prove independent signatures, current content and assigned-trainer authority over HTTP."""

from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text

from app.models.communications import Message
from app.models.people import StaffUser, Trainer
from app.models.session_signoffs import SessionSignoff
from app.models.training import CreditDebit, TrainingSession
from tests.request_budget import request_budget
from tests.test_session_acknowledgements_api import review
from tests.test_session_acknowledgements_api import save as complete
from tests.test_session_outcomes_api import STROKES
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login
from tests.test_trainer_details import save as save_profile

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
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, identity)
        original = booking.training_date, booking.starts_at, booking.ends_at
        now = session.scalar(text("SELECT clock_timestamp() AT TIME ZONE 'Asia/Singapore'"))
        future = now + timedelta(minutes=5)
        if (future + timedelta(minutes=30)).date() != future.date():
            future = (future + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        booking.training_date, booking.starts_at = future.date(), future.time()
        booking.ends_at = (future + timedelta(minutes=30)).time()
    assert (
        api.get(f"/api/sessions/{identity}/acknowledgement-review?signing=true").status_code == 409
    )
    assert sign(api, identity, {"expected": "a" * 64}, "client").status_code == 409
    assert (
        complete(api, identity, {"expected": "a" * 64}, trainerSignature=STROKES).status_code == 409
    )
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 0
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0
        booking = session.get(TrainingSession, identity)
        booking.training_date, booking.starts_at, booking.ends_at = original
    viewed = review(api, identity)
    assert sign(api, identity, viewed, "trainer").status_code == 403
    assert complete(api, identity, viewed).status_code == 409
    client_key = uuid4()
    signed = sign(api, identity, viewed, "client", client_key)
    assert signed.status_code == 200, signed.text
    assert sign(api, identity, viewed, "client", client_key).json() == signed.json()
    assert api.get(f"/api/session-sign-offs/{client_key}").json() == signed.json()
    assert sign(api, identity, viewed, "client", uuid4(), signerName="Other").status_code == 409
    assert sign(api, identity, viewed, "client", client_key, signerName="Other").status_code == 409
    assert (
        complete(
            api, identity, viewed, method="signature", signerName="Client", signature=STROKES
        ).status_code
        == 409
    )
    assert (
        complete(
            api,
            identity,
            viewed,
            method="signature",
            signerName="Client",
            signature=STROKES,
            trainerSignature=STROKES,
        ).status_code
        == 403
    )
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    assert api.get(f"/api/session-sign-offs/{client_key}").status_code == 404
    viewed = review(api, identity)
    key = uuid4()
    # Rejection after adding the trainer row must roll back that row as well as credit.
    rejected = complete(
        api,
        identity,
        viewed,
        method="signature",
        signerName="Wrong client",
        signature=STROKES,
        trainerSignature=STROKES,
    )
    assert rejected.status_code == 409
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 1
    result = complete(
        api,
        identity,
        viewed,
        key,
        method="signature",
        signerName="Client",
        signature=STROKES,
        trainerSignature=STROKES,
    )
    assert result.status_code == 200, result.text
    assert (
        complete(
            api,
            identity,
            viewed,
            key,
            method="signature",
            signerName="Client",
            signature=STROKES,
            trainerSignature=STROKES,
        ).json()
        == result.json()
    )
    assert api.get(f"/api/session-acknowledgements/{key}").json() == result.json()
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 1
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 2


def test_manager_reviews_a_renamed_trainer_without_invalidating_saved_client_evidence(api, graph):
    identity, key = graph["session_id"], uuid4()
    opened = review(api, identity)
    assert save_profile(api, graph, {"name": "Corrected Trainer"}).status_code == 200
    assert sign(api, identity, opened, "client").status_code == 409
    fresh = review(api, identity)
    assert fresh["version"] == opened["version"]
    assert fresh["expected"] != opened["expected"]
    assert fresh["signoffs"] == []
    # An unrelated profile change does not replace the reviewed participants.
    assert save_profile(api, graph, {"qualifications": "Updated"}, version=2).status_code == 200
    signed = sign(api, identity, fresh, "client", key)
    assert signed.status_code == 200, signed.text
    assert save_profile(api, graph, {"name": "New Trainer Name"}, version=3).status_code == 200
    assert sign(api, identity, fresh, "client", key).json() == signed.json()
    assert api.get(f"/api/session-sign-offs/{key}").json() == signed.json()
    assert review(api, identity)["signoffs"] == [signed.json()]


@pytest.mark.parametrize("attended", [False, True])
def test_trainer_rename_during_completion_requires_a_new_review(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito, attended
):
    identity, key = graph["session_id"], uuid4()
    body = {"trainerSignature": STROKES}
    if attended:
        assert sign(api, identity, review(api, identity), "client").status_code == 200
        body.update(method="signature", signerName="Client", signature=STROKES)
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    opened = review(api, identity)

    def rename(name):
        with domain_db.transaction() as session:
            trainer = session.get(Trainer, graph["trainer_id"])
            session.get(StaffUser, trainer.user_id).name = trainer.name = name
            trainer.version += 1

    rename("Corrected Trainer")
    assert sign(api, identity, opened, "trainer").status_code == 409
    assert complete(api, identity, opened, **body).status_code == 409
    fresh = review(api, identity)
    assert fresh["version"] == opened["version"]
    assert fresh["signoffs"] == opened["signoffs"]
    assert fresh["used"] == opened["used"]
    result = complete(api, identity, fresh, key, **body)
    assert result.status_code == 200, result.text
    rename("Updated Again")
    assert complete(api, identity, fresh, key, **body).json() == result.json()
    assert api.get(f"/api/session-acknowledgements/{key}").json() == result.json()
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 1
        trainer_names = session.scalars(
            select(SessionSignoff.signer_name).where(SessionSignoff.kind == "trainer")
        )
        assert list(trainer_names) == ["Corrected Trainer"]


def test_content_change_requires_fresh_signatures_without_erasing_originals(
    api, domain_db, graph, auth_settings, auth_service, fake_cognito
):
    identity = graph["session_id"]
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    with request_budget(domain_db, fake_cognito, reads=1, statements=13):
        viewed = review(api, identity)
    for kind in ("trainer", "client"):
        key = uuid4()
        with request_budget(domain_db, fake_cognito, reads=1, statements=15):
            saved = sign(api, identity, viewed, kind, key)
        assert saved.status_code == 200
        with request_budget(domain_db, fake_cognito, reads=1, statements=9):
            assert sign(api, identity, viewed, kind, key).json() == saved.json()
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
    assert api.get(f"/api/sessions/{identity}/details").json()["signoffHistory"] == []
    assert complete(api, identity, current).status_code == 409
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(SessionSignoff)) == 2
        assert session.scalar(select(func.count()).select_from(CreditDebit)) == 0
    # Completion stays permanent while later outcome corrections can be signed afresh.
    for kind in ("trainer", "client"):
        assert sign(api, identity, current, kind).status_code == 200
    key = uuid4()
    body = dict(method="signature", signerName="Client", signature=STROKES)
    with request_budget(domain_db, fake_cognito, reads=1, statements=26):
        saved = complete(api, identity, current, key, **body)
    assert saved.status_code == 200
    with request_budget(domain_db, fake_cognito, reads=1, statements=5):
        assert complete(api, identity, current, key, **body).json() == saved.json()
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
        # The first debit on this two-session package triggers one reminder.
        # Replaying the completion or signing a correction cannot send another.
        renewals = select(func.count()).select_from(Message).where(Message.kind == "renewal")
        assert session.scalar(renewals) == 1
