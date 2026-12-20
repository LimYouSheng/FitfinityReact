"""Real PostgreSQL session, replay and independent-request regressions."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event

import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.auth.admin import link_identity, maintain
from app.auth.errors import AuthError, unavailable
from app.auth.security import handle_hash
from app.models.authentication import AuthAccount, AuthFlow, AuthSession
from app.models.people import StaffIdentity, StaffUser, Trainer

pytestmark = pytest.mark.database


def count(service, model):
    with service.db.transaction() as session:
        return session.scalar(select(func.count()).select_from(model))


def test_login_requires_mfa_then_uses_stored_principal(auth_service, fake_cognito, graph):
    first = auth_service.sign_in("owner@example.test", "initial-password")
    assert first.body["challenge"] == "SOFTWARE_TOKEN_MFA"
    assert not first.session_handle and count(auth_service, AuthSession) == 0
    with auth_service.db.transaction() as session:
        flow = session.scalar(select(AuthFlow))
        assert flow.provider_state != b"opaque-provider-session-value"
        assert flow.handle_hash == handle_hash(first.flow_handle)
    fake_cognito.claims.update(role="attacker", user_id="invented-owner")
    statements = []

    def record_sql(_conn, _cursor, statement, *_):
        statements.append(statement)

    event.listen(auth_service.db.engine, "before_cursor_execute", record_sql)
    try:
        done = auth_service.challenge(first.flow_handle, code="123456")
    finally:
        event.remove(auth_service.db.engine, "before_cursor_execute", record_sql)
    assert 0 < len(statements) <= 10
    assert not any("INSERT INTO auth_accounts" in sql for sql in statements)
    assert done.body["user"]["id"] == str(graph["owner_id"])
    assert done.body["user"]["role"] == "owner"
    assert not {"AccessToken", "RefreshToken", "IdToken"} & done.body.keys()
    assert auth_service.me(done.session_handle).body["user"] == done.body["user"]
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert count(auth_service, AuthSession) == 1


@pytest.mark.parametrize("step", ["tokens", "SMS_MFA", "CUSTOM_CHALLENGE", "SELECT_MFA_TYPE"])
def test_unapproved_or_missing_mfa_never_creates_a_session(auth_service, fake_cognito, step):
    fake_cognito.begin_step = step
    with pytest.raises(AuthError):
        auth_service.sign_in("owner@example.test", "initial-password")
    assert count(auth_service, AuthSession) == 0
    with auth_service.db.transaction() as session:
        assert session.scalar(select(AuthFlow.step)) == "ended"


def test_temporary_password_then_totp_enrolment(auth_service, fake_cognito):
    fake_cognito.begin_step = "NEW_PASSWORD_REQUIRED"
    first = auth_service.sign_in("owner@example.test", "temporary-password")
    assert first.body["challenge"] == "NEW_PASSWORD_REQUIRED"
    setup = auth_service.challenge(first.flow_handle, new_password="long-lowercase-passphrase")
    assert setup.body["challenge"] == "MFA_SETUP"
    assert setup.body["secretCode"] == "ABCDEFGHIJKLMNOP234567"
    assert count(auth_service, AuthSession) == 0
    done = auth_service.challenge(first.flow_handle, code="123456")
    assert done.session_handle
    assert fake_cognito.calls == ["begin", "answer", "associate", "verify_totp", "answer", "user"]
    with auth_service.db.transaction() as session:
        assert session.scalar(select(AuthFlow.provider_state)) is None


def test_bad_codes_exhaust_the_durable_attempt_limit(auth_service, fake_cognito):
    first = auth_service.sign_in("owner@example.test", "password")
    fake_cognito.errors["answer"] = AuthError("INVALID_CODE", "Invalid code.", 400)
    for _ in range(6):
        with pytest.raises(AuthError):
            auth_service.challenge(first.flow_handle, code="000000")
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert fake_cognito.calls.count("answer") == 6
    assert count(auth_service, AuthSession) == 0


@pytest.mark.parametrize("step", ["MFA_SETUP", "SOFTWARE_TOKEN_MFA"])
@pytest.mark.parametrize("setting", [None, [], "absent"])
def test_completed_totp_reconciles_missing_preference_before_session(
    auth_service, fake_cognito, step, setting
):
    fake_cognito.begin_step = step
    fake_cognito.user_changes["UserMFASettingList"] = setting
    fake_cognito.activate_totp = True
    if setting == "absent":
        original_user = fake_cognito.user

        def without_setting(access):
            result = original_user(access)
            if result.get("UserMFASettingList") == "absent":
                result.pop("UserMFASettingList")
            return result

        fake_cognito.user = without_setting
    first = auth_service.sign_in("owner@example.test", "password")
    assert count(auth_service, AuthSession) == 0
    done = auth_service.challenge(first.flow_handle, code="123456")
    assert done.session_handle and count(auth_service, AuthSession) == 1
    assert fake_cognito.calls[-3:] == ["user", "enable_totp", "user"]
    assert "AccessToken" not in done.body
    # Subsequent login reads the enabled preference without another write.
    fake_cognito.begin_step = "SOFTWARE_TOKEN_MFA"
    again = auth_service.sign_in("owner@example.test", "password")
    assert auth_service.challenge(again.flow_handle, code="123456").session_handle
    assert fake_cognito.calls.count("enable_totp") == 1


@pytest.mark.parametrize("failure", ["provider", "readback", "changed_identity"])
def test_totp_preference_failure_never_creates_session(auth_service, fake_cognito, failure):
    fake_cognito.user_changes["UserMFASettingList"] = []
    if failure == "provider":
        fake_cognito.errors["enable_totp"] = AuthError("AUTH_UNAVAILABLE", "Unavailable", 503)
    elif failure == "changed_identity":
        fake_cognito.activate_totp = True
        fake_cognito.after_enable_totp = lambda: fake_cognito.user_changes.update(
            Username="different-user"
        )
    first = auth_service.sign_in("owner@example.test", "password")
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert count(auth_service, AuthSession) == 0
    assert fake_cognito.calls.count("enable_totp") == 1
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert fake_cognito.calls.count("enable_totp") == 1


@pytest.mark.parametrize("operation", ["verify_totp", "answer"])
def test_rejected_totp_never_enables_preference(auth_service, fake_cognito, operation):
    fake_cognito.begin_step = "MFA_SETUP"
    fake_cognito.user_changes["UserMFASettingList"] = []
    fake_cognito.errors[operation] = AuthError("INVALID_CODE", "Invalid code", 400)
    first = auth_service.sign_in("owner@example.test", "password")
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert "enable_totp" not in fake_cognito.calls
    assert count(auth_service, AuthSession) == 0


@pytest.mark.parametrize("change", ["inactive", "unmapped", "username", "subject", "email"])
def test_totp_reconciliation_requires_matching_active_identity(
    auth_service, fake_cognito, graph, change
):
    first = auth_service.sign_in("owner@example.test", "password")
    fake_cognito.user_changes["UserMFASettingList"] = []
    fake_cognito.activate_totp = True
    if change in {"inactive", "unmapped"}:
        with auth_service.db.transaction() as session:
            if change == "inactive":
                session.get(StaffUser, graph["owner_id"]).status = "inactive"
            else:
                session.scalar(select(StaffIdentity)).status = "inactive"
    elif change == "username":
        fake_cognito.claims["username"] = "different-user"
        fake_cognito.user_changes["Username"] = "different-user"
    else:
        fake_cognito.user_changes["UserAttributes"] = [
            {"Name": "sub", "Value": "other" if change == "subject" else "identity-subject-one"},
            {"Name": "email_verified", "Value": "false" if change == "email" else "true"},
        ]
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert "enable_totp" not in fake_cognito.calls
    assert count(auth_service, AuthSession) == 0


def test_totp_reconciliation_rechecks_local_identity_after_provider_write(
    auth_service, fake_cognito
):
    fake_cognito.user_changes["UserMFASettingList"] = []
    fake_cognito.activate_totp = True

    def disable_identity():
        with auth_service.db.transaction() as session:
            session.scalar(select(StaffIdentity)).status = "inactive"

    fake_cognito.after_enable_totp = disable_identity
    first = auth_service.sign_in("owner@example.test", "password")
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert count(auth_service, AuthSession) == 0


def test_credentials_without_fresh_mfa_cannot_reenable_preference(auth_service, fake_cognito):
    fake_cognito.user_changes["UserMFASettingList"] = []
    fake_cognito.activate_totp = True
    with pytest.raises(AuthError):
        auth_service._credentials(fake_cognito.tokens()["AuthenticationResult"]["AccessToken"])
    assert "enable_totp" not in fake_cognito.calls


def test_expired_challenge_does_not_contact_provider(auth_service, fake_cognito):
    first = auth_service.sign_in("owner@example.test", "password")
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(minutes=6)
    before = list(fake_cognito.calls)
    with pytest.raises(AuthError):
        auth_service.challenge(first.flow_handle, code="123456")
    assert fake_cognito.calls == before


@pytest.mark.parametrize(
    "change", ["unmapped", "inactive", "wrong_subject", "unverified_email", "no_mfa"]
)
def test_provider_success_cannot_bypass_local_identity_or_staff_requirements(
    auth_service, fake_cognito, graph, change
):
    if change == "unmapped":
        with auth_service.db.transaction() as session:
            identity = session.scalar(select(StaffIdentity))
            identity.status = "inactive"
    if change == "inactive":
        with auth_service.db.transaction() as session:
            session.get(StaffUser, graph["owner_id"]).status = "inactive"
    if change == "wrong_subject":
        fake_cognito.claims["sub"] = "someone-else"
        fake_cognito.user_changes["UserAttributes"] = [
            {"Name": "sub", "Value": "someone-else"},
            {"Name": "email_verified", "Value": "true"},
        ]
    if change == "unverified_email":
        fake_cognito.user_changes["UserAttributes"] = [
            {"Name": "sub", "Value": "identity-subject-one"},
            {"Name": "email_verified", "Value": "false"},
        ]
    if change == "no_mfa":
        fake_cognito.user_changes["UserMFASettingList"] = []
    with pytest.raises(AuthError):
        first = auth_service.sign_in("owner@example.test", "password")
        auth_service.challenge(first.flow_handle, code="123456")
    assert count(auth_service, AuthSession) == 0


def test_trainer_role_and_identity_come_from_database(auth_service, fake_cognito, graph):
    with auth_service.db.transaction() as session:
        session.add(
            StaffIdentity(
                user_id=graph["user_id"],
                issuer=auth_service.settings.cognito_issuer,
                subject="trainer-subject",
                provider_username="provider-username-one",
            )
        )
    fake_cognito.claims.update(role="owner", sub="trainer-subject")
    fake_cognito.user_changes["UserAttributes"] = [
        {"Name": "sub", "Value": "trainer-subject"},
        {"Name": "email_verified", "Value": "true"},
    ]
    first = auth_service.sign_in("trainer@example.test", "password")
    done = auth_service.challenge(first.flow_handle, code="123456")
    assert done.body["user"]["role"] == "trainer"
    assert done.body["user"]["trainerId"] == str(graph["trainer_id"])
    with auth_service.db.transaction() as session:
        session.get(Trainer, graph["trainer_id"]).status = "inactive"
        # The core lifecycle trigger requires matching evidence.
        from app.models.people import LifecycleEvent

        session.add(
            LifecycleEvent(
                trainer_id=graph["trainer_id"],
                status="inactive",
                reason="owner",
                actor_id=graph["owner_id"],
                actor_name="Owner Original",
            )
        )
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)


@pytest.mark.parametrize("change", ["status", "email", "identity"])
def test_identity_changes_revoke_sessions_without_resurrection(auth_service, login, graph, change):
    done = login()
    with auth_service.db.transaction() as session:
        if change == "identity":
            identity = session.scalar(select(StaffIdentity))
            identity.status = "inactive"
        else:
            user = session.get(StaffUser, graph["owner_id"])
            setattr(user, change, "inactive" if change == "status" else "changed@example.test")
    if change == "status":
        with auth_service.db.transaction() as session:
            session.get(StaffUser, graph["owner_id"]).status = "active"
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)
    with auth_service.db.transaction() as session:
        record = session.scalar(select(AuthSession))
        assert record.closed_at is not None and record.revoke_pending


def test_absolute_expiry_blocks_session_without_provider_call(auth_service, login, fake_cognito):
    done = login()
    with auth_service.db.transaction() as session:
        stored = session.scalar(select(AuthSession))
        assert stored.expires_at - stored.authenticated_at == timedelta(hours=24)
    auth_service.clock = lambda: done.expires_at - timedelta(seconds=1)
    bootstrap = auth_service.bootstrap(done.session_handle)
    assert bootstrap.body["expiresAt"] == done.expires_at.isoformat()
    before = list(fake_cognito.calls)
    auth_service.clock = lambda: done.expires_at
    for operation in (auth_service.bootstrap, auth_service.me, auth_service.refresh):
        with pytest.raises(AuthError) as failure:
            operation(done.session_handle)
        assert failure.value.code == "SESSION_EXPIRED"
    assert fake_cognito.calls == before


def test_refresh_rotates_secret_without_extending_absolute_session(auth_service, login):
    done = login()
    with auth_service.db.transaction() as session:
        original = session.scalar(select(AuthSession))
    refreshed = auth_service.refresh(done.session_handle)
    with auth_service.db.transaction() as session:
        current = session.scalar(select(AuthSession))
    assert current.refresh_cipher != original.refresh_cipher
    assert current.expires_at == original.expires_at
    assert current.handle_hash == original.handle_hash
    assert current.refresh_lease_id is None
    assert refreshed.body["refreshed"] is True


def test_concurrent_refresh_only_calls_provider_once(auth_service, login, fake_cognito):
    done = login()
    entered, release = Event(), Event()

    def pause():
        entered.set()
        assert release.wait(5)

    fake_cognito.before_refresh = pause
    with ThreadPoolExecutor(max_workers=1) as executor:
        first = executor.submit(auth_service.refresh, done.session_handle)
        try:
            assert entered.wait(5)
            with pytest.raises(AuthError) as failure:
                auth_service.refresh(done.session_handle)
            assert failure.value.code == "AUTH_BUSY"
        finally:
            release.set()
        assert first.result().body["refreshed"]
    assert fake_cognito.calls.count("refresh") == 1


def test_concurrent_challenge_is_consumed_only_once(auth_service, fake_cognito):
    first = auth_service.sign_in("owner@example.test", "password")
    entered, release = Event(), Event()
    answer = fake_cognito.answer

    def pause(*args):
        entered.set()
        assert release.wait(5)
        return answer(*args)

    fake_cognito.answer = pause
    with ThreadPoolExecutor(max_workers=1) as executor:
        pending = executor.submit(auth_service.challenge, first.flow_handle, code="123456")
        try:
            assert entered.wait(5)
            with pytest.raises(AuthError) as failure:
                auth_service.challenge(first.flow_handle, code="123456")
            assert failure.value.code == "AUTH_BUSY"
        finally:
            release.set()
        assert pending.result().session_handle
    assert count(auth_service, AuthSession) == 1


def test_sign_out_wins_against_inflight_refresh(auth_service, login, fake_cognito):
    done = login()
    replacement = []

    def replace_session():
        auth_service.sign_out(done.session_handle)
        replacement.append(login())

    fake_cognito.before_refresh = replace_session
    with pytest.raises(AuthError):
        auth_service.refresh(done.session_handle)
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)
    with auth_service.db.transaction() as session:
        assert (
            session.scalar(
                select(func.count())
                .select_from(AuthSession)
                .where(AuthSession.closed_at.is_not(None))
            )
            == 1
        )
    assert auth_service.me(replacement[0].session_handle).body["user"]["role"] == "owner"


def test_failed_refresh_closes_the_uncertain_session(auth_service, login, fake_cognito):
    done = login()
    fake_cognito.errors["refresh"] = unavailable()
    with pytest.raises(AuthError):
        auth_service.refresh(done.session_handle)
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)


def test_abandoned_refresh_lease_cannot_retry_a_consumed_token(auth_service, login, fake_cognito):
    from uuid import uuid4

    done = login()
    with auth_service.db.transaction() as session:
        record = session.scalar(select(AuthSession))
        record.refresh_lease_id = uuid4()
        record.refresh_lease_until = auth_service.clock() - timedelta(seconds=1)
    before = list(fake_cognito.calls)
    with pytest.raises(AuthError) as failure:
        auth_service.refresh(done.session_handle)
    assert failure.value.code == "SESSION_EXPIRED"
    assert fake_cognito.calls == before
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)


def test_sign_out_is_immediate_with_retryable_provider_revocation(
    auth_service, login, fake_cognito
):
    done = login()
    fake_cognito.errors["revoke"] = unavailable()
    assert auth_service.sign_out(done.session_handle).body["signedOut"]
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)
    with auth_service.db.transaction() as session:
        record = session.scalar(select(AuthSession))
        assert record.closed_at and record.revoke_pending and record.refresh_cipher
    fake_cognito.errors.clear()
    assert auth_service.drain_revocations() == 1
    with auth_service.db.transaction() as session:
        assert session.scalar(select(AuthSession.refresh_cipher)) is None
    assert auth_service.sign_out(done.session_handle).body["signedOut"]


def test_signed_out_handle_cannot_sign_out_later_sessions(auth_service, login):
    old = login()
    auth_service.sign_out(old.session_handle)
    current = login()
    assert auth_service.sign_out(old.session_handle).body["signedOut"]
    with pytest.raises(AuthError):
        auth_service.sign_out(old.session_handle, everywhere=True)
    assert auth_service.me(current.session_handle).body["user"]["role"] == "owner"


def test_successful_password_change_revokes_all_sessions(auth_service, login):
    from app.models.email_delivery import EmailDelivery

    auth_service.db.sessions.configure(info={"transactional_email_enabled": True})
    one, two = login(), login()
    result = auth_service.change_password(one.session_handle, "old-password", "new-long-passphrase")
    assert result.body["passwordChanged"] and result.body["signedOut"]
    with auth_service.db.transaction() as session:
        alert = session.scalars(select(EmailDelivery)).one()
        assert alert.kind == "password_changed" and alert.recipient == "owner@example.test"
        assert "new-long-passphrase" not in alert.body
    for done in [one, two]:
        with pytest.raises(AuthError):
            auth_service.me(done.session_handle)
    current = login()
    with pytest.raises(AuthError):
        auth_service.change_password(one.session_handle, "old-password", "another-long-passphrase")
    assert auth_service.me(current.session_handle).body["user"]["role"] == "owner"


def test_wrong_current_password_preserves_sessions(auth_service, login, fake_cognito):
    done = login()
    fake_cognito.errors["change_password"] = AuthError()
    with pytest.raises(AuthError):
        auth_service.change_password(done.session_handle, "wrong-password", "new-long-passphrase")
    assert auth_service.me(done.session_handle).body["user"]["role"] == "owner"


def test_logout_during_password_change_cannot_cancel_the_revocation_barrier(
    auth_service, login, fake_cognito
):
    one, two = login(), login()

    def change(*_):
        auth_service.sign_out(one.session_handle)
        with pytest.raises(AuthError) as failure:
            auth_service.me(two.session_handle)
        assert failure.value.code == "AUTH_BUSY"

    fake_cognito.change_password = change
    assert auth_service.change_password(
        one.session_handle, "old-password", "new-long-passphrase"
    ).body["passwordChanged"]
    for done in [one, two]:
        with pytest.raises(AuthError) as failure:
            auth_service.me(done.session_handle)
        assert failure.value.code == "SESSION_EXPIRED"


def test_login_attempt_budget_is_shared_across_requests(auth_service, fake_cognito):
    fake_cognito.errors["begin"] = AuthError()
    for _ in range(10):
        with pytest.raises(AuthError):
            auth_service.sign_in("owner@example.test", "wrong-password")
    with pytest.raises(AuthError) as failure:
        auth_service.sign_in("owner@example.test", "wrong-password")
    assert failure.value.code == "AUTH_RATE_LIMITED"
    assert fake_cognito.calls.count("begin") == 10


def test_ambiguous_password_change_recovers_by_revoking_old_authority(
    auth_service, login, fake_cognito
):
    done = login()
    fake_cognito.errors["change_password"] = unavailable()
    with pytest.raises(AuthError):
        auth_service.change_password(done.session_handle, "old-password", "new-long-passphrase")
    with pytest.raises(AuthError) as failure:
        auth_service.me(done.session_handle)
    assert failure.value.code == "AUTH_BUSY"
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(seconds=31)
    with pytest.raises(AuthError) as failure:
        auth_service.me(done.session_handle)
    assert failure.value.code == "SESSION_EXPIRED"
    with auth_service.db.transaction() as session:
        assert session.scalar(select(AuthAccount.pending_id)) is None


def test_recovery_is_generic_and_resets_revoke_existing_sessions(auth_service, login):
    done = login()
    unknown = auth_service.forgot_password("unknown@example.test")
    known = auth_service.forgot_password("owner@example.test")
    assert unknown.body == known.body
    assert len(unknown.flow_handle) == len(known.flow_handle) == 43
    result = auth_service.reset_password(known.flow_handle, "123456", "a-new-long-password")
    assert result.body["passwordReset"] and result.body["signedOut"]
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)
    current = login()
    with pytest.raises(AuthError):
        auth_service.reset_password(known.flow_handle, "123456", "another-new-password")
    assert auth_service.me(current.session_handle).body["user"]["role"] == "owner"


def test_wrong_recovery_code_preserves_session_and_can_retry(auth_service, login, fake_cognito):
    done = login()
    recovery = auth_service.forgot_password("owner@example.test")
    fake_cognito.errors["reset"] = AuthError("INVALID_CODE", "Invalid code.", 400)
    with pytest.raises(AuthError):
        auth_service.reset_password(recovery.flow_handle, "000000", "a-new-long-password")
    assert auth_service.me(done.session_handle).body["user"]
    fake_cognito.errors.clear()
    assert auth_service.reset_password(recovery.flow_handle, "123456", "a-new-long-password").body[
        "passwordReset"
    ]


def test_identity_link_requires_explicit_user_and_verified_subject(auth_service, graph):
    remote = {
        "Enabled": True,
        "UserStatus": "CONFIRMED",
        "Username": "another-provider-name",
        "UserAttributes": [
            {"Name": "sub", "Value": "another-subject"},
            {"Name": "email_verified", "Value": "true"},
            {"Name": "email", "Value": "trainer@example.test"},
        ],
    }
    with pytest.raises(ValueError):
        link_identity(
            auth_service.db,
            auth_service.settings,
            remote,
            "another-subject",
            staff_id=graph["owner_id"],
        )
    result = link_identity(
        auth_service.db, auth_service.settings, remote, "another-subject", staff_id=graph["user_id"]
    )
    assert result == str(graph["user_id"])
    assert (
        link_identity(
            auth_service.db,
            auth_service.settings,
            remote,
            "another-subject",
            staff_id=graph["user_id"],
        )
        == result
    )
    with pytest.raises(ValueError):
        link_identity(
            auth_service.db,
            auth_service.settings,
            remote,
            "wrong-subject",
            staff_id=graph["user_id"],
        )


def test_saved_auth_state_blocks_downgrade(auth_service, login, migrate):
    login()
    with pytest.raises(DBAPIError, match="populated attribution downgrade refused"):
        migrate("downgrade", "20260915_0002")
    assert count(auth_service, AuthSession) == 1
    with auth_service.db.transaction() as session:
        assert session.scalar(text("SELECT version_num FROM alembic_version")) == "20261220_0070"


def test_session_identity_foreign_key_rejects_cross_account_link(auth_service, login, graph):
    login()
    with pytest.raises(IntegrityError), auth_service.db.transaction() as session:
        session.scalar(select(AuthSession)).user_id = graph["user_id"]


def test_identity_ownership_remains_immutable_after_enabling_auth(auth_service, graph):
    for attribute, value in [
        ("subject", "replacement"),
        ("user_id", graph["user_id"]),
        ("provider_username", "replacement-provider"),
    ]:
        with pytest.raises(IntegrityError), auth_service.db.transaction() as session:
            setattr(session.scalar(select(StaffIdentity)), attribute, value)
    with pytest.raises(IntegrityError), auth_service.db.transaction() as session:
        session.delete(session.scalar(select(StaffIdentity)))


def test_legacy_identity_can_bind_provider_username_once(domain_db, graph, auth_settings):
    with domain_db.transaction() as session:
        record = StaffIdentity(
            user_id=graph["owner_id"], issuer=auth_settings.cognito_issuer, subject="legacy-subject"
        )
        session.add(record)
        session.flush()
        identity = record.id
    with domain_db.transaction() as session:
        session.get(StaffIdentity, identity).provider_username = "verified-provider-name"
    with domain_db.transaction() as session:
        assert session.get(StaffIdentity, identity).provider_username == "verified-provider-name"
        assert session.scalar(select(AuthAccount.epoch)) == 1
    with pytest.raises(IntegrityError), domain_db.transaction() as session:
        session.get(StaffIdentity, identity).provider_username = None


def test_maintenance_removes_only_expired_challenges_and_closed_revoked_sessions(
    auth_service, login
):
    # Existing short sessions retain their stored expiry after the runtime policy changes.
    auth_service.settings.auth_session_hours = 8
    done = login()
    auth_service.settings.auth_session_hours = 24
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(hours=9)
    assert maintain(auth_service)["providerRevocationsCompleted"] == 1
    with pytest.raises(AuthError):
        auth_service.me(done.session_handle)
    auth_service.clock = lambda: now + timedelta(days=9)
    result = maintain(auth_service)
    assert result["expiredFlowsRemoved"] == 1
    assert result["closedSessionsRemoved"] == 1


def daily_code(secret, now):
    import base64

    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.twofactor.totp import TOTP

    return TOTP(base64.b32decode(secret), 6, hashes.SHA1(), 30).generate(now.timestamp()).decode()


def daily_login(auth):
    flow = auth.sign_in("owner@example.test", "initial-password")
    return auth.challenge(flow.flow_handle, code="123456").session_handle


def shared_login(auth, email="owner@example.test"):
    from tests.auth_fixtures import new_secret

    auth.settings.daily_mfa_enabled = True
    auth.provider.begin_step = "MFA_SETUP"
    secret = new_secret()
    auth.provider.associate = lambda state: {"SecretCode": secret, "Session": "associated"}
    now = auth.clock()
    auth.clock = lambda: now
    start = auth.sign_in(email, "initial-password")
    handle = auth.challenge(start.flow_handle, code=daily_code(secret, now)).session_handle
    auth.provider.begin_step = "SOFTWARE_TOKEN_MFA"
    auth.clock = lambda: now + timedelta(seconds=30)
    return handle, start.body


def test_daily_gate_blocks_protected_access_but_allows_status_refresh_and_unlock(
    auth_service, fake_cognito
):
    from uuid import uuid4

    from app.auth.daily_mfa import DailyMfa

    auth_service.settings.auth_session_hours = 48
    handle, enrollment = shared_login(auth_service)
    daily = DailyMfa(auth_service)
    assert auth_service.me(handle).body["dailyMfa"]["state"] == "ready"
    assert auth_service.principal(handle)[0]["role"] == "owner"
    # A persisted session from yesterday with freshly refreshed, genuinely signed access JWT.
    now = auth_service.clock()
    auth_service.clock = lambda: now
    with auth_service.db.transaction() as session:
        record = session.scalar(select(AuthSession))
        record.authenticated_at = now - timedelta(days=1)
        record.daily_mfa_at = now - timedelta(days=1)
        fake_cognito.auth_time = int(record.authenticated_at.timestamp())
    auth_service.refresh(handle)
    assert auth_service.me(handle).body["dailyMfa"]["state"] == "locked"
    with pytest.raises(AuthError) as failure:
        auth_service.principal(handle)
    assert failure.value.code == "DAILY_MFA_REQUIRED"
    auth_service.clock = lambda: now + timedelta(seconds=30)
    result = daily.verify(
        handle, daily_code(enrollment["secretCode"], auth_service.clock()), uuid4()
    )
    assert auth_service.principal(handle)[0]["role"] == "owner"
    assert auth_service.me(handle).body["dailyMfa"]["state"] == "ready"
    assert result["verifiedAt"] == auth_service.clock().isoformat()
    auth_service.sign_out(handle)
    with pytest.raises(AuthError) as failure:
        daily.verify(handle, "123456", uuid4())
    assert failure.value.code == "SESSION_EXPIRED"


def test_daily_deadline_is_rechecked_inside_authorized_transaction(auth_service, fake_cognito):
    from types import SimpleNamespace

    from starlette.requests import Request

    from app.api.dependencies import authorized_transaction

    auth_service.settings.auth_session_hours = 48
    handle, _ = shared_login(auth_service)
    now = auth_service.clock()
    with auth_service.db.transaction() as session:
        record = session.scalar(select(AuthSession))
        record.authenticated_at = now - timedelta(days=1)
        record.daily_mfa_at = now - timedelta(days=1) + timedelta(seconds=1)
        fake_cognito.auth_time = int(record.authenticated_at.timestamp())
    auth_service.refresh(handle)
    auth_service.clock = lambda: now
    principal = auth_service.principal

    def crossed_deadline(value):
        result = principal(value)
        auth_service.clock = lambda: now + timedelta(seconds=2)
        return result

    auth_service.principal = crossed_deadline
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/directory",
            "headers": [(b"cookie", f"{auth_service.settings.session_cookie}={handle}".encode())],
            "app": SimpleNamespace(
                state=SimpleNamespace(auth=auth_service, auth_settings=auth_service.settings)
            ),
        }
    )
    with pytest.raises(AuthError) as failure, authorized_transaction(request):
        pytest.fail("Protected transaction must not yield after the daily deadline")
    assert failure.value.code == "DAILY_MFA_REQUIRED"


def test_interrupted_setup_resumes_from_fresh_provider_mfa(auth_service, fake_cognito):
    from app.models.authentication import AuthDailyFactor
    from tests.auth_fixtures import new_secret

    auth_service.settings.daily_mfa_enabled = True
    fake_cognito.begin_step = "MFA_SETUP"
    secret = new_secret()
    fake_cognito.associate = lambda _: {"SecretCode": secret, "Session": "setup"}
    start = auth_service.sign_in("owner@example.test", "password")
    fake_cognito.errors["answer"] = unavailable()
    with pytest.raises(AuthError):
        auth_service.challenge(start.flow_handle, code=daily_code(secret, auth_service.clock()))
    assert count(auth_service, AuthSession) == 0
    with auth_service.db.transaction() as session:
        factor = session.scalar(select(AuthDailyFactor))
        assert secret.encode() not in factor.setup_cipher and not factor.secret_cipher
    fake_cognito.errors.clear()
    fake_cognito.begin_step = "SOFTWARE_TOKEN_MFA"
    now = auth_service.clock()
    replay = auth_service.sign_in("owner@example.test", "password")
    with pytest.raises(AuthError, match="already used"):
        auth_service.challenge(replay.flow_handle, code=daily_code(secret, now))
    assert count(auth_service, AuthSession) == 0
    auth_service.clock = lambda: now + timedelta(seconds=30)
    login = auth_service.sign_in("owner@example.test", "password")
    assert "secretCode" not in login.body
    handle = auth_service.challenge(
        login.flow_handle, code=daily_code(secret, auth_service.clock())
    ).session_handle
    assert auth_service.me(handle).body["dailyMfa"]["state"] == "ready"


def test_concurrent_setup_and_expired_setup_are_rejected(auth_service, fake_cognito):
    from app.models.authentication import AuthDailyFactor
    from tests.auth_fixtures import new_secret

    auth_service.settings.daily_mfa_enabled = True
    fake_cognito.begin_step = "MFA_SETUP"
    secret = new_secret()
    fake_cognito.associate = lambda _: {"SecretCode": secret, "Session": "setup"}
    start = auth_service.sign_in("owner@example.test", "password")
    with pytest.raises(AuthError) as failure:
        auth_service.sign_in("owner@example.test", "password")
    assert failure.value.code == "MFA_SETUP_PENDING"
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(minutes=6)
    with pytest.raises(AuthError):
        auth_service.challenge(start.flow_handle, code=daily_code(secret, auth_service.clock()))
    maintain(auth_service)
    with auth_service.db.transaction() as session:
        assert session.scalar(select(AuthDailyFactor)).setup_cipher is None
    assert not count(auth_service, AuthSession)


def test_daily_bad_code_limit_survives_calls_and_does_not_unlock(auth_service):
    from uuid import uuid4

    from app.auth.daily_mfa import DailyMfa
    from app.models.authentication import AuthDailyFactor

    handle, _ = shared_login(auth_service)
    service = DailyMfa(auth_service)
    for _ in range(6):
        with pytest.raises(AuthError) as failure:
            service.verify(handle, "not-a-code", uuid4())
        assert failure.value.code == "INVALID_CODE"
    with pytest.raises(AuthError) as failure:
        service.verify(handle, "123456", uuid4())
    assert failure.value.code == "MFA_RATE_LIMITED"
    with auth_service.db.transaction() as session:
        factor = session.scalar(select(AuthDailyFactor))
        assert factor.attempts == 6 and factor.shared
        assert session.scalar(select(AuthSession.daily_mfa_at)) is None


def test_daily_code_is_consumed_across_sessions_and_unlock_is_session_specific(auth_service):
    from uuid import uuid4

    from app.auth.daily_mfa import DailyMfa

    second = daily_login(auth_service)
    first, enrollment = shared_login(auth_service)
    service = DailyMfa(auth_service)
    code = daily_code(enrollment["secretCode"], auth_service.clock())
    service.verify(first, code, uuid4())
    with pytest.raises(AuthError) as failure:
        service.verify(second, code, uuid4())
    assert failure.value.code == "INVALID_CODE"
    with auth_service.db.transaction() as session:
        other = session.scalar(
            select(AuthSession).where(AuthSession.handle_hash == handle_hash(second))
        )
        assert other.daily_mfa_at is None
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(seconds=30)
    result = service.verify(
        second, daily_code(enrollment["secretCode"], auth_service.clock()), uuid4()
    )
    assert result["verifiedAt"] == auth_service.clock().isoformat()


def test_daily_concurrent_verification_has_one_winner(auth_service):
    from uuid import uuid4

    from app.auth.daily_mfa import DailyMfa

    second = daily_login(auth_service)
    first, enrollment = shared_login(auth_service)
    service = DailyMfa(auth_service)
    now = auth_service.clock()
    auth_service.clock = lambda: now + timedelta(seconds=30)
    code = daily_code(enrollment["secretCode"], auth_service.clock())

    def attempt(handle):
        try:
            service.verify(handle, code, uuid4())
            return "verified"
        except AuthError as error:
            return error.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(attempt, [first, second]))
    assert sorted(outcomes) == ["INVALID_CODE", "verified"]


def test_daily_populated_migration_cannot_drop_shared_factor(auth_service, migrate):
    from app.models.authentication import AuthDailyFactor

    shared_login(auth_service)
    with pytest.raises(DBAPIError, match="preserve shared authenticator"):
        migrate("downgrade", "20261130_0057")
    with auth_service.db.transaction() as session:
        assert session.scalar(select(AuthDailyFactor)).shared
        assert session.scalar(text("SELECT version_num FROM alembic_version")) == "20261220_0070"


def test_daily_factor_rejects_missing_replay_counter(auth_service, graph):
    from uuid import uuid4

    from app.models.authentication import AuthDailyFactor

    with pytest.raises(IntegrityError), auth_service.db.transaction() as session:
        session.add(
            AuthDailyFactor(
                user_id=graph["owner_id"],
                credential_id=uuid4(),
                secret_cipher=b"invalid",
                last_used_step=None,
            )
        )


def test_daily_concurrent_confirmation_recovers_same_request_once(auth_service):
    from uuid import uuid4

    from app.auth.daily_mfa import DailyMfa

    handle, enrollment = shared_login(auth_service)
    service = DailyMfa(auth_service)
    code, request_id = daily_code(enrollment["secretCode"], auth_service.clock()), uuid4()
    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = list(pool.map(lambda _: service.verify(handle, code, request_id), range(2)))
    assert replies[0] == replies[1]


def test_daily_expired_enrollment_is_cleared_before_closed_session_cleanup(auth_service):
    from uuid import uuid4

    from app.models.authentication import AuthDailyFactor

    daily_login(auth_service)
    now = auth_service.clock()
    with auth_service.db.transaction() as session:
        record = session.scalar(select(AuthSession))
        record.closed_at = now - timedelta(days=8)
        record.access_cipher = record.refresh_cipher = None
        session.add(
            AuthDailyFactor(
                user_id=record.user_id,
                pending_id=uuid4(),
                pending_cipher=b"legacy",
                pending_session_id=record.id,
                pending_until=now - timedelta(seconds=1),
            )
        )
    assert maintain(auth_service)["closedSessionsRemoved"] == 1
    with auth_service.db.transaction() as session:
        factor = session.scalar(select(AuthDailyFactor))
        assert factor.pending_cipher is None and factor.pending_session_id is None


@pytest.mark.parametrize("action", ["enroll", "confirm", "verify"])
def test_daily_http_requires_csrf_before_any_factor_mutation(auth_service, auth_settings, action):
    from uuid import uuid4

    from fastapi.testclient import TestClient

    from app.main import create_app
    from app.models.authentication import AuthDailyFactor

    auth_settings.daily_mfa_enabled = True
    handle = daily_login(auth_service)
    app = create_app(auth_settings)
    with TestClient(app, base_url="https://testserver") as client:
        app.state.auth = auth_service
        client.cookies.set(auth_settings.session_cookie, handle)
        body = {} if action == "enroll" else {"code": "123456", "requestId": str(uuid4())}
        response = client.post(
            "/auth/daily-mfa/" + action, json=body, headers={"Origin": "https://staff.example"}
        )
    if action == "verify":
        assert response.status_code == 403 and response.json()["error"]["code"] == "CSRF_REJECTED"
    else:
        assert response.status_code == 404
    assert count(auth_service, AuthDailyFactor) == 0


def test_daily_http_feature_is_disabled_by_default(auth_service, auth_settings):
    from fastapi.testclient import TestClient

    from app.auth.security import csrf_token
    from app.main import create_app
    from app.models.authentication import AuthDailyFactor

    handle = daily_login(auth_service)
    with TestClient(create_app(auth_settings), base_url="https://testserver") as client:
        client.app.state.auth = auth_service
        client.cookies.set(auth_settings.session_cookie, handle)
        response = client.post(
            "/auth/daily-mfa/verify",
            json={"code": "123456", "requestId": "00000000-0000-0000-0000-000000000001"},
            headers={"Origin": "https://staff.example", "X-CSRF-Token": csrf_token(handle)},
        )
    assert response.status_code == 404
    assert count(auth_service, AuthDailyFactor) == 0


def test_daily_http_enrollment_recovery_replay_and_signout(auth_service, auth_settings):
    from uuid import uuid4

    from fastapi.testclient import TestClient

    from app.auth.security import csrf_token
    from app.main import create_app

    auth_settings.daily_mfa_enabled = True
    handle, enrollment = shared_login(auth_service)
    headers = {"Origin": "https://staff.example", "X-CSRF-Token": csrf_token(handle)}
    with TestClient(create_app(auth_settings), base_url="https://testserver") as client:
        client.app.state.auth = auth_service
        client.cookies.set(auth_settings.session_cookie, handle)
        for path in ("enroll", "confirm"):
            assert (
                client.post("/auth/daily-mfa/" + path, json={}, headers=headers).status_code == 404
            )
        code = daily_code(enrollment["secretCode"], auth_service.clock())
        body = {"code": code, "requestId": str(uuid4())}
        verified = client.post("/auth/daily-mfa/verify", json=body, headers=headers)
        assert verified.status_code == 200 and set(verified.json()) == {"verifiedAt"}
        assert "set-cookie" not in verified.headers
        assert (
            client.post("/auth/daily-mfa/verify", json=body, headers=headers).json()
            == verified.json()
        )
        replay = client.post(
            "/auth/daily-mfa/verify", json={**body, "requestId": str(uuid4())}, headers=headers
        )
        assert replay.status_code == 400 and replay.json()["error"]["code"] == "INVALID_CODE"
        malformed = client.post(
            "/auth/daily-mfa/verify", json={**body, "code": "private-bad-code"}, headers=headers
        )
        assert malformed.status_code == 422 and "private-bad-code" not in malformed.text
        auth_service.sign_out(handle)
        assert client.post("/auth/daily-mfa/verify", json=body, headers=headers).status_code == 401


def test_cognito_setup_supplies_daily_factor_and_blocks_replay(auth_service, fake_cognito):
    from uuid import uuid4

    from app.auth.daily_mfa import DailyMfa
    from app.models.authentication import AuthDailyFactor
    from tests.auth_fixtures import new_secret

    auth_service.settings.daily_mfa_enabled = True
    fake_cognito.begin_step = "MFA_SETUP"
    secret = new_secret()
    fake_cognito.associate = lambda state: {"Session": "associated", "SecretCode": secret}
    start = auth_service.sign_in("owner@example.test", "initial-password")
    assert start.body["secretCode"] == secret
    code = daily_code(secret, auth_service.clock())
    handle = auth_service.challenge(start.flow_handle, code=code).session_handle
    assert auth_service.me(handle).body["dailyMfa"]["state"] == "ready"
    with auth_service.db.transaction() as session:
        factor = session.scalar(select(AuthDailyFactor))
        assert factor.shared and secret.encode() not in factor.secret_cipher
        assert factor.setup_cipher is None
    with pytest.raises(AuthError, match="already used"):
        DailyMfa(auth_service).verify(handle, code, uuid4())
    fake_cognito.begin_step = "SOFTWARE_TOKEN_MFA"
    start = auth_service.sign_in("owner@example.test", "initial-password")
    with pytest.raises(AuthError, match="already used"):
        auth_service.challenge(start.flow_handle, code=code)
