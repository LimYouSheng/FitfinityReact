"""Real DB/HTTP email verification with a deterministic provider; never sends real mail."""

from contextlib import closing, contextmanager
from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import DBAPIError

from app.api.staff_authority import lock_authority
from app.auth.errors import AuthError, unavailable
from app.database import Database
from app.models.authentication import AuthAccount, AuthSession
from app.models.communications import MessageReceipt
from app.models.email_changes import StaffEmailChange
from app.models.people import StaffIdentity, StaffUser, Trainer
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database
NEW_EMAIL = "verified-new@example.test"


@pytest.fixture
def email_flow(api, auth_service, auth_settings, domain_db, graph, fake_cognito, monkeypatch):
    with domain_db.transaction() as session:
        session.add(
            StaffIdentity(
                user_id=graph["user_id"],
                issuer=auth_settings.cognito_issuer,
                subject="email-trainer",
                provider_username="email-trainer-name",
            )
        )
        old = session.get(StaffUser, graph["user_id"]).email
    state = {"email": old, "pending": None, "sent": 0, "verified": 0}

    def send(access, email):
        fake_cognito._call("request_email_change")
        state["pending"] = email
        state["sent"] += 1

    def verify(access, code):
        fake_cognito._call("verify_email_change")
        if code != "123456":
            raise AuthError("INVALID_CODE", "The code is invalid or expired.", 400)
        state["email"] = state["pending"]
        state["verified"] += 1
        fake_cognito.user_changes["UserAttributes"] = [
            {"Name": "sub", "Value": "email-trainer"},
            {"Name": "email_verified", "Value": "true"},
            {"Name": "email", "Value": state["email"]},
        ]

    monkeypatch.setattr(fake_cognito, "request_email_change", send, raising=False)
    monkeypatch.setattr(fake_cognito, "verify_email_change", verify, raising=False)

    def login():
        fake_cognito.claims = {"sub": "email-trainer", "username": "email-trainer-name"}
        fake_cognito.user_changes = {
            "Username": "email-trainer-name",
            "UserAttributes": [
                {"Name": "sub", "Value": "email-trainer"},
                {"Name": "email_verified", "Value": "true"},
                {"Name": "email", "Value": state["email"]},
            ],
        }
        with domain_db.transaction() as session:
            local_email = session.get(StaffUser, graph["user_id"]).email
        flow = auth_service.sign_in(local_email, "initial-password-value")
        signed = auth_service.challenge(flow.flow_handle, code="123456")
        api.cookies.clear()
        api.cookies.set(auth_settings.session_cookie, signed.session_handle)
        api.headers["X-CSRF-Token"] = signed.body["csrfToken"]
        return signed

    state.update(login=login, old=old, verify=verify, send=send)
    return state


def request_email(api, graph, *, email=NEW_EMAIL, key=None, version=1):
    return api.post(
        f"/api/trainers/{graph['trainer_id']}/email-change",
        json={"email": email, "expectedVersion": version},
        headers={"Idempotency-Key": str(key or uuid4())},
    )


def post(api, change, action, **body):
    return api.post(f"/auth/email-change/{change['id']}/{action}", json=body)


@contextmanager
def email_budget(db, provider, *, reads, statements):
    """Include auth, lease writes, notice closure and revocation in the request budget."""
    before = provider.calls.count("user")
    count = 0

    def capture(*_args):
        nonlocal count
        count += 1

    event.listen(db.engine, "before_cursor_execute", capture)
    try:
        yield
    finally:
        event.remove(db.engine, "before_cursor_execute", capture)
    assert provider.calls.count("user") - before == reads
    assert 0 < count <= statements


def test_verified_switch_is_atomic_and_revokes_sessions(api, graph, email_flow, domain_db):
    key = uuid4()
    created = request_email(api, graph, key=key)
    assert created.status_code == 200, created.text
    change = created.json()
    assert request_email(api, graph, key=key).json() == change
    assert request_email(api, graph, key=key, email="different@example.test").status_code == 409
    assert request_email(api, graph).status_code == 409
    assert email_flow["sent"] == 0
    subject = f"/api/portal/inbox?subject={change['id']}"
    assert api.get(subject).status_code == 404
    with domain_db.transaction() as session:
        assert session.scalars(
            select(MessageReceipt.user_id).where(MessageReceipt.message_id == UUID(change["id"]))
        ).all() == [graph["user_id"]]
    # A manager cannot send or confirm using their own token for another account.
    assert post(api, change, "send").status_code == 404
    assert post(api, change, "verify", code="123456").status_code == 404
    assert api.get("/auth/email-change").json() == {"change": None}
    email_flow["login"]()
    assert api.get("/auth/email-change").json()["change"] == change
    notice = api.get(subject)
    assert notice.status_code == 200, notice.text
    item = notice.json()["items"][0]
    assert item["kind"] == "trainer_email_verification" and not item["read"]
    assert NEW_EMAIL not in notice.text and item["id"] == change["id"]
    assert email_flow["sent"] == 0
    assert post(api, change, "send").json()["state"] == "pending"
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == email_flow["old"]
        assert session.get(Trainer, graph["trainer_id"]).email == email_flow["old"]
    done = post(api, change, "verify", code="123456")
    assert done.status_code == 200, done.text
    assert done.json()["state"] == "completed" and done.json()["signedOut"] is True
    assert api.get("/me").status_code == 401
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == NEW_EMAIL
        assert session.get(Trainer, graph["trainer_id"]).email == NEW_EMAIL
        assert session.scalar(select(StaffEmailChange)).completed_at is not None
    email_flow["login"]()
    assert api.get("/me").json()["user"]["email"] == NEW_EMAIL
    closed = api.get(subject).json()["items"][0]
    assert closed["kind"] == "trainer_email_completed" and closed["read"]
    assert post(api, change, "reconcile").json()["state"] == "completed"
    assert email_flow["sent"] == email_flow["verified"] == 1


def test_pending_address_is_reserved_against_onboarding(api, graph, email_flow, domain_db, migrate):
    assert request_email(api, graph).status_code == 200
    with (
        pytest.raises(DBAPIError, match="staff email reserved"),
        domain_db.transaction() as session,
    ):
        session.add(StaffUser(name="Competing Admin", email=NEW_EMAIL, role="admin"))
    with (
        pytest.raises(DBAPIError, match="immutable email change"),
        domain_db.transaction() as session,
    ):
        change = session.scalar(select(StaffEmailChange))
        session.delete(change)
    with pytest.raises(DBAPIError, match="populated attribution downgrade refused"):
        migrate("downgrade", "20261013_0012")
    assert email_flow["sent"] == 0


@pytest.mark.parametrize("email", ["owner@example.test", "not-an-email", "a\n@example.test"])
def test_conflicting_or_invalid_address_never_sends(api, graph, email_flow, email):
    assert request_email(api, graph, email=email).status_code in {409, 422}
    assert email_flow["sent"] == 0


def test_invalid_code_is_bounded_and_does_not_switch(api, graph, email_flow, domain_db):
    change = request_email(api, graph).json()
    email_flow["login"]()
    assert post(api, change, "send").status_code == 200
    for _ in range(6):
        assert post(api, change, "verify", code="000000").status_code == 400
    assert post(api, change, "verify", code="123456").status_code == 429
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == email_flow["old"]
        assert session.scalar(select(StaffEmailChange)).state == "pending"


def test_lost_verification_response_reconciles_without_repeating_code(
    api, graph, email_flow, auth_service, fake_cognito, monkeypatch, domain_db
):
    change = request_email(api, graph).json()
    email_flow["login"]()
    with email_budget(domain_db, fake_cognito, reads=2, statements=21):
        assert post(api, change, "send").status_code == 200

    def lost(access, code):
        email_flow["verify"](access, code)
        raise unavailable()

    monkeypatch.setattr(fake_cognito, "verify_email_change", lost)
    assert post(api, change, "verify", code="123456").status_code == 503
    assert post(api, change, "reconcile").status_code == 409
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(seconds=31)
    with email_budget(domain_db, fake_cognito, reads=1, statements=18):
        completed = post(api, change, "reconcile")
    assert completed.status_code == 200, completed.text
    assert completed.json()["state"] == "completed"
    assert email_flow["verified"] == 1
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == NEW_EMAIL


def test_lost_send_needs_explicit_action_and_preserves_old_address(
    api, graph, email_flow, auth_service, fake_cognito, monkeypatch, domain_db
):
    # A request reserved by the outgoing version has no inbox receipt yet.
    with monkeypatch.context() as prior:
        prior.setattr("app.api.email_changes.notify_trainer", lambda session, change: None)
        change = request_email(api, graph).json()
    email_flow["login"]()
    subject = f"/api/portal/inbox?subject={change['id']}"
    assert api.get(subject).json()["items"][0]["kind"] == "trainer_email_verification"
    email_flow["login"]()
    assert api.get(subject).json()["total"] == 1
    assert email_flow["sent"] == 0

    def lost(access, email):
        email_flow["send"](access, email)
        raise unavailable()

    monkeypatch.setattr(fake_cognito, "request_email_change", lost)
    assert post(api, change, "send").status_code == 503
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(seconds=31)
    assert post(api, change, "reconcile").json()["state"] == "sending"
    assert email_flow["sent"] == 1
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == email_flow["old"]
    assert post(api, change, "verify", code="123456").json()["state"] == "completed"


def test_deactivation_during_provider_confirmation_cannot_commit(
    api, graph, email_flow, fake_cognito, monkeypatch, domain_db
):
    change = request_email(api, graph).json()
    email_flow["login"]()
    assert post(api, change, "send").status_code == 200

    def deactivate(access, code):
        email_flow["verify"](access, code)
        with domain_db.transaction() as session:
            session.get(StaffUser, graph["user_id"]).status = "inactive"

    monkeypatch.setattr(fake_cognito, "verify_email_change", deactivate)
    assert post(api, change, "verify", code="123456").status_code == 401
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == email_flow["old"]
        assert session.scalar(select(StaffEmailChange)).state == "verifying"


def test_request_rechecks_version_role_and_csrf(api, graph, email_flow):
    assert request_email(api, graph, version=2).status_code == 409
    token = api.headers.pop("X-CSRF-Token")
    assert request_email(api, graph).status_code == 403
    api.headers["X-CSRF-Token"] = token
    email_flow["login"]()
    assert request_email(api, {**graph, "trainer_id": uuid4()}).status_code == 403


@pytest.fixture
def managed_mail(api, email_flow, auth_settings, monkeypatch):
    """Capture only synthetic SES delivery and simulate signed Cognito directory reads."""
    from app.auth.trainer_email import TrainerEmailProvider

    provider = TrainerEmailProvider(auth_settings, api.app.state.invitations)
    sent = []
    monkeypatch.setattr(
        provider, "send", lambda email, code, attempt: sent.append((email, code, attempt))
    )

    def directory(operation, Username, **kwargs):
        assert Username == "email-trainer-name"
        if operation == "admin_update_user_attributes":
            attributes = {item["Name"]: item["Value"] for item in kwargs["UserAttributes"]}
            assert attributes["email_verified"] == "true"
            email_flow["verified"] += 1
            email_flow["email"] = attributes["email"]
            return {}
        assert operation == "admin_get_user"
        return {
            "Username": Username,
            "Enabled": True,
            "UserStatus": "CONFIRMED",
            "UserAttributes": [
                {"Name": "sub", "Value": "email-trainer"},
                {"Name": "email", "Value": email_flow["email"]},
                {"Name": "email_verified", "Value": "true"},
            ],
        }

    monkeypatch.setattr(provider.directory, "_call", directory)
    monkeypatch.setattr(api.app.state, "trainer_email", provider, raising=False)
    return sent


def test_manager_verifies_without_holder_session(
    api, graph, domain_db, managed_mail, email_flow, fake_cognito
):
    key = uuid4()
    with email_budget(domain_db, fake_cognito, reads=2, statements=20):
        change = request_email(api, graph, key=key).json()
    assert change["state"] == "pending"
    with email_budget(domain_db, fake_cognito, reads=1, statements=6):
        assert request_email(api, graph, key=key).json() == change
    assert len(managed_mail) == 1 and managed_mail[0][0] == NEW_EMAIL
    code = managed_mail[0][1]
    wrong = f"{(int(code) + 1) % 1000000:06d}"
    assert post(api, change, "verify", code=wrong).status_code == 400
    assert email_flow["verified"] == 0
    assert post(api, change, "send").status_code == 429
    with email_budget(domain_db, fake_cognito, reads=2, statements=32):
        done = post(api, change, "verify", code=code)
    assert done.status_code == 200, done.text
    assert done.json() == {**change, "state": "completed", "signedOut": False}
    assert post(api, change, "verify", code=code).json() == done.json()
    assert email_flow["verified"] == 1
    assert api.get("/api/directory").status_code == 200
    with domain_db.transaction() as session:
        assert session.get(StaffUser, graph["user_id"]).email == NEW_EMAIL
        assert session.get(Trainer, graph["trainer_id"]).email == NEW_EMAIL


def test_rejected_initial_send_has_a_recoverable_receipt(api, graph, managed_mail, monkeypatch):
    from app.auth.errors import AuthError

    provider = api.app.state.trainer_email

    def reject(*_):
        raise AuthError("EMAIL_SEND_FAILED", "Rejected.", 422)

    key = uuid4()
    with monkeypatch.context() as patch:
        patch.setattr(provider, "send", reject)
        change = request_email(api, graph, key=key).json()
        assert change["state"] == "requested"
    assert request_email(api, graph, key=key).json() == change
    assert not managed_mail
    assert post(api, change, "send").json()["state"] == "pending"
    assert len(managed_mail) == 1


def test_managed_expiry_and_attempt_limits(api, graph, managed_mail, domain_db, email_flow):
    change = request_email(api, graph).json()
    with domain_db.transaction() as session:
        row = session.get(StaffEmailChange, UUID(change["id"]))
        row.last_sent_at -= timedelta(minutes=11)
    assert post(api, change, "verify", code=managed_mail[0][1]).status_code == 422
    assert post(api, change, "send").status_code == 200
    code = managed_mail[1][1]
    for _ in range(6):
        wrong = f"{(int(code) + 1) % 1000000:06d}"
        assert post(api, change, "verify", code=wrong).status_code == 400
    assert post(api, change, "verify", code=code).status_code == 429
    assert email_flow["verified"] == 0


def test_manager_reconciles_lost_update(
    api, graph, managed_mail, auth_service, email_flow, monkeypatch
):
    change = request_email(api, graph).json()
    provider = api.app.state.trainer_email
    update = provider.update

    def lost(*args):
        update(*args)
        raise unavailable()

    monkeypatch.setattr(provider, "update", lost)
    assert post(api, change, "verify", code=managed_mail[0][1]).status_code == 503
    assert post(api, change, "reconcile").status_code == 409
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(seconds=31)
    assert post(api, change, "reconcile").json()["state"] == "completed"
    assert email_flow["verified"] == 1


def test_trainer_can_only_request_own_address(api, graph, managed_mail, email_flow):
    email_flow["login"]()
    assert request_email(api, {**graph, "trainer_id": uuid4()}).status_code == 403
    key = uuid4()
    change = request_email(api, graph, key=key).json()
    assert api.get(f"/api/trainer-email-requests/{key}").json() == change
    assert post(api, change, "verify", code=managed_mail[0][1]).json()["signedOut"]
    assert api.get("/auth/email-change").status_code == 401


def test_cancel_releases_chain_without_resetting_budget(
    api, graph, domain_db, managed_mail, email_flow, auth_settings
):
    auth_settings.staff_email_corrections_enabled = True
    first = request_email(api, graph).json()
    second = api.post(
        f"/api/trainers/{graph['trainer_id']}/email-change",
        json={"email": "corrected@example.test", "supersedes": first["id"], "expectedVersion": 1},
        headers={"Idempotency-Key": str(uuid4())},
    ).json()
    code = managed_mail[-1][1]
    cancelled = post(api, second, "cancel")
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json() == {**second, "state": "superseded"}
    with domain_db.transaction() as session:
        for change in (first, second):
            row = session.get(StaffEmailChange, UUID(change["id"]))
            assert row.reservation_released_at and bool(row.cancelled_by) == (change == second)
    assert post(api, second, "verify", code=code).status_code == 409
    assert post(api, first, "cancel").status_code == 409
    fresh = request_email(api, graph).json()
    assert fresh["id"] != first["id"]
    assert post(api, second, "cancel").json() == cancelled.json()
    assert api.get(f"/api/trainers/{graph['trainer_id']}/email-change").json()["change"] == fresh
    with domain_db.transaction() as session:
        assert session.get(StaffEmailChange, UUID(fresh["id"])).sends == 3
    assert email_flow["verified"] == 0
    email_flow["login"]()
    assert post(api, fresh, "cancel").status_code == 200
    assert api.get("/auth/email-change").json() == {"change": None}
    assert api.get("/me").json()["user"]["email"] == email_flow["old"]


def test_cancel_cannot_race_provider_verification(api, graph, managed_mail, monkeypatch):
    row = request_email(api, graph).json()
    provider = api.app.state.trainer_email
    update = provider.update
    attempts = []

    def updating(*args):
        attempts.append(post(api, row, "cancel").status_code)
        return update(*args)

    monkeypatch.setattr(provider, "update", updating)
    assert post(api, row, "verify", code=managed_mail[0][1]).status_code == 200
    assert attempts == [409]
    assert post(api, row, "cancel").status_code == 409


def test_trainer_authority_holds_all_five_locks_until_commit(
    email_flow, domain_db, auth_service, database_settings
):
    signed = email_flow["login"]()
    verified, role = auth_service._email_session(signed.session_handle)
    assert role == "trainer"
    # A competing process has its own one-connection pool.
    with closing(Database(database_settings)) as other, domain_db.transaction() as session:
        lock_authority(session, verified, role, exclusive=True)
        for model, key, shared in (
            (StaffUser, StaffUser.id == verified.user_id, False),
            (Trainer, Trainer.user_id == verified.user_id, False),
            (StaffIdentity, StaffIdentity.id == verified.identity_id, True),
            (AuthAccount, AuthAccount.user_id == verified.user_id, False),
            (AuthSession, AuthSession.id == verified.id, True),
        ):
            query = select(model).where(key).with_for_update(read=not shared, nowait=True)
            with pytest.raises(DBAPIError) as blocked, other.transaction() as rival:
                rival.execute(query).one()
            assert blocked.value.orig.sqlstate == "55P03"
