"""Synthetic rehearsal of the operator runbook; no live AWS."""

import boto3
import pytest
from botocore.exceptions import ClientError
from botocore.stub import Stubber
from sqlalchemy import select

from app.auth.errors import AuthError
from app.models.authentication import AuthAccount, AuthDailyFactor, AuthSession
from app.models.people import StaffIdentity, StaffUser

pytestmark = pytest.mark.database


@pytest.mark.parametrize("uncertain", [False, True])
def test_operator_recovery_preserves_identity_and_never_revives_old_authority(
    auth_service, auth_settings, fake_cognito, login, graph, uncertain
):
    """Exercise actual identity triggers/epochs; substitute only the Cognito operation."""
    from tests.test_auth_sessions import shared_login

    signed_handle, daily_setup = shared_login(auth_service)
    pending = auth_service.sign_in("owner@example.test", "initial-password-value")
    db = auth_service.db
    with db.transaction() as session:
        identity = session.scalar(
            select(StaffIdentity).where(StaffIdentity.user_id == graph["owner_id"])
        )
        old_daily_credential = session.get(AuthDailyFactor, graph["owner_id"]).credential_id
        bound = (
            identity.id,
            identity.user_id,
            identity.issuer,
            identity.subject,
            identity.provider_username,
        )
        session.add(AuthAccount(user_id=graph["user_id"], epoch=7))
    with db.transaction() as session:
        session.get(AuthAccount, graph["owner_id"], with_for_update=True)
        identity = session.get(StaffIdentity, bound[0], with_for_update=True)
        assert (
            identity.user_id,
            identity.issuer,
            identity.subject,
            identity.provider_username,
        ) == bound[1:]
        identity.status = "inactive"
    for operation in (
        lambda: auth_service.me(signed_handle),
        lambda: auth_service.refresh(signed_handle),
        lambda: auth_service.challenge(pending.flow_handle, code="123456"),
        lambda: auth_service.sign_in("owner@example.test", "initial-password-value"),
    ):
        with pytest.raises(AuthError):
            operation()
    # This operator-owned SDK client is deliberately separate from runtime Cognito.
    admin = boto3.client(
        "cognito-idp",
        region_name="ap-southeast-1",
        aws_access_key_id="synthetic-test-only",
        aws_secret_access_key="synthetic-test-only",
    )
    parameters = {"UserPoolId": auth_settings.cognito_pool_id, "Username": bound[4]}
    try:
        with Stubber(admin) as stub:
            stub.add_response("admin_user_global_sign_out", {}, parameters)
            if uncertain:
                stub.add_client_error(
                    "admin_delete_software_token",
                    "InternalErrorException",
                    expected_params=parameters,
                )
            else:
                stub.add_response("admin_delete_software_token", {}, parameters)
                stub.add_response(
                    "admin_get_user",
                    {
                        "Username": bound[4],
                        "Enabled": True,
                        "UserStatus": "CONFIRMED",
                        "UserAttributes": [
                            {"Name": "sub", "Value": bound[3]},
                            {"Name": "email_verified", "Value": "true"},
                        ],
                        "UserMFASettingList": [],
                    },
                    parameters,
                )
            admin.admin_user_global_sign_out(**parameters)
            if uncertain:
                with pytest.raises(ClientError):
                    admin.admin_delete_software_token(**parameters)
            else:
                admin.admin_delete_software_token(**parameters)
                remote = admin.admin_get_user(**parameters)
                attributes = {row["Name"]: row["Value"] for row in remote["UserAttributes"]}
                assert remote["Username"] == bound[4] and attributes["sub"] == bound[3]
                assert remote["Enabled"] and attributes["email_verified"] == "true"
                assert remote["UserMFASettingList"] == []
            stub.assert_no_pending_responses()
    finally:
        admin.close()
    if not uncertain:
        # Runbook release happens only after independently confirmed provider state.
        with db.transaction() as session:
            session.get(AuthAccount, graph["owner_id"], with_for_update=True)
            factor = session.get(AuthDailyFactor, graph["owner_id"], with_for_update=True)
            assert factor.credential_id == old_daily_credential
            session.delete(factor)
            session.get(StaffIdentity, bound[0], with_for_update=True).status = "active"
        new_handle, replacement = shared_login(auth_service)
        assert replacement["secretCode"] != daily_setup["secretCode"]
        assert auth_service.me(new_handle).body["dailyMfa"]["state"] == "ready"
        assert auth_service.principal(new_handle)[0]["id"] == str(graph["owner_id"])
    else:
        with pytest.raises(AuthError):
            auth_service.sign_in("owner@example.test", "initial-password-value")
    with pytest.raises(AuthError):
        auth_service.me(signed_handle)
    with pytest.raises(AuthError):
        auth_service.challenge(pending.flow_handle, code="123456")
    with db.transaction() as session:
        identity = session.get(StaffIdentity, bound[0])
        assert (
            identity.id,
            identity.user_id,
            identity.issuer,
            identity.subject,
            identity.provider_username,
        ) == bound
        assert identity.status == ("inactive" if uncertain else "active")
        assert session.get(StaffUser, graph["owner_id"]).status == "active"
        assert session.get(AuthAccount, graph["user_id"]).epoch == 7
        old = session.scalar(select(AuthSession).where(AuthSession.closed_at.is_not(None)))
        assert old.access_cipher is None and old.revoke_pending


def delegated_login(auth, settings):
    from tests.test_auth_sessions import shared_login

    with auth.db.transaction() as session:
        admin = StaffUser(
            name="Reset Admin",
            role="admin",
            email="reset@example.test",
            reset_trainer_authenticators=True,
        )
        session.add(admin)
        session.flush()
        session.add(
            StaffIdentity(
                user_id=admin.id,
                issuer=settings.cognito_issuer,
                subject="admin-sub",
                provider_username="reset-admin",
            )
        )
    auth.provider.claims = {"sub": "admin-sub", "username": "reset-admin"}
    auth.provider.user_changes = {
        "Username": "reset-admin",
        "UserAttributes": [
            {"Name": "sub", "Value": "admin-sub"},
            {"Name": "email_verified", "Value": "true"},
        ],
    }
    return shared_login(auth, admin.email)


@pytest.mark.parametrize(
    "role,uncertain,delegated",
    [
        ("trainer", False, False),
        ("admin", False, False),
        ("trainer", True, False),
        ("trainer", False, True),
        ("trainer", True, True),
    ],
)
def test_reset_is_audited_revokes_and_does_not_repeat(
    auth_service, auth_settings, graph, role, uncertain, delegated
):
    from datetime import timedelta
    from uuid import uuid4

    from app.auth.invitations import CognitoInvitations
    from app.auth.recovery import reset_authenticator, reset_status
    from app.auth.routes import AuthenticatorResetRequest
    from app.models.authentication import AuthenticatorReset
    from app.models.email_delivery import EmailDelivery
    from tests.test_auth_sessions import daily_code, shared_login

    handle, setup = (
        delegated_login(auth_service, auth_settings) if delegated else shared_login(auth_service)
    )
    actor, verified = auth_service.principal(handle)
    assert actor["role"] == ("admin" if delegated else "owner")
    db = auth_service.db
    db.sessions.configure(info={"transactional_email_enabled": True})
    with db.transaction() as session:
        if role == "admin":
            target = StaffUser(name="Admin", role="admin", email="admin@example.test")
            session.add(target)
            session.flush()
        else:
            target = session.get(StaffUser, graph["user_id"])
        identity = StaffIdentity(
            user_id=target.id,
            issuer=auth_settings.cognito_issuer,
            subject="other-subject",
            provider_username="other-user",
        )
        session.add(identity)
        session.flush()
        session.add(AuthAccount(user_id=target.id, epoch=1))
        now = auth_service.clock()
        old = AuthSession(
            user_id=target.id,
            identity_id=identity.id,
            handle_hash="e" * 64,
            epoch=1,
            authenticated_at=now,
            expires_at=now + timedelta(hours=24),
            access_expires_at=now + timedelta(minutes=1),
            access_cipher=b"encrypted",
            refresh_cipher=b"encrypted",
        )
        session.add(old)
    profile_id = target.id if role == "admin" else graph["trainer_id"]
    request = AuthenticatorResetRequest(
        profileId=profile_id,
        role=role,
        email=target.email,
        code=daily_code(setup["secretCode"], now),
        requestId=uuid4(),
    )
    admin = boto3.client(
        "cognito-idp",
        region_name="ap-southeast-1",
        aws_access_key_id="test-only",
        aws_secret_access_key="test-only",
    )
    provider = CognitoInvitations(auth_settings, admin)
    params = {"UserPoolId": auth_settings.cognito_pool_id, "Username": identity.provider_username}
    remote = {
        "Username": identity.provider_username,
        "Enabled": True,
        "UserStatus": "CONFIRMED",
        "UserAttributes": [
            {"Name": "sub", "Value": identity.subject},
            {"Name": "email", "Value": target.email},
            {"Name": "email_verified", "Value": "true"},
        ],
    }

    def status():
        return reset_status(auth_service, provider, handle, role, profile_id)

    # An invitation and a legacy provider-only registration can both lack
    # local credentials. Only a verified software token is resettable.
    with Stubber(admin) as stub:
        stub.add_response(
            "admin_get_user", dict(remote, UserStatus="FORCE_CHANGE_PASSWORD"), params
        )
        assert status() == "setup_pending"
        stub.add_response("admin_get_user", remote, params)
        assert status() == "setup_pending"
        stub.add_response("admin_get_user", dict(remote, Username="other-account"), params)
        assert status() == "unavailable"
        stub.add_client_error("admin_get_user", "InternalErrorException", expected_params=params)
        assert status() == "unavailable"
        stub.add_response(
            "admin_get_user", dict(remote, UserMFASettingList=["SOFTWARE_TOKEN_MFA"]), params
        )
        assert status() == "available"
        stub.assert_no_pending_responses()
    with db.transaction() as session:
        session.add(
            AuthDailyFactor(
                user_id=target.id,
                credential_id=uuid4(),
                shared=True,
                secret_cipher=b"encrypted",
                last_used_step=123,
            )
        )
    assert status() == "available"

    def reset(body=request):
        return reset_authenticator(auth_service, provider, handle, body)

    with Stubber(admin) as stub:
        with pytest.raises(AuthError, match="cannot reset"):
            reset(request.model_copy(update={"profileId": graph["owner_id"], "role": "admin"}))
        if delegated:
            for target_role in ("admin", "owner"):
                with pytest.raises(AuthError, match="cannot reset"):
                    reset_status(auth_service, provider, handle, target_role, verified.user_id)
                with pytest.raises(AuthError, match="cannot reset"):
                    reset(
                        request.model_copy(
                            update={"profileId": verified.user_id, "role": target_role}
                        )
                    )
        with pytest.raises(AuthError, match="Reload"):
            reset(request.model_copy(update={"email": "wrong@example.test"}))
        with pytest.raises(AuthError, match="already used"):
            reset(
                request.model_copy(
                    update={
                        "code": type(request.code)(
                            daily_code(setup["secretCode"], now - timedelta(seconds=30))
                        )
                    }
                )
            )
        stub.add_response(
            "admin_get_user", dict(remote, UserMFASettingList=["SOFTWARE_TOKEN_MFA"]), params
        )
        stub.add_response("admin_user_global_sign_out", {}, params)
        if uncertain:
            stub.add_client_error(
                "admin_delete_software_token", "InternalErrorException", expected_params=params
            )
            for _ in range(2):
                with pytest.raises(AuthError, match="suspended"):
                    reset()
        else:
            stub.add_response("admin_delete_software_token", {}, params)
            stub.add_response("admin_get_user", remote, params)
            assert reset() == reset() == {"completedAt": now}
        stub.assert_no_pending_responses()
    assert status() == ("unconfirmed" if uncertain else "setup_pending")
    provider.close()
    with db.transaction() as session:
        assert session.get(StaffIdentity, identity.id).status == (
            "inactive" if uncertain else "active"
        )
        assert session.get(StaffUser, target.id).status == "active"
        assert session.get(AuthSession, old.id).closed_at
        assert session.get(AuthDailyFactor, target.id).secret_cipher is None
        assert session.get(AuthDailyFactor, verified.user_id).shared
        receipt = session.get(AuthenticatorReset, request.requestId)
        assert receipt.actor_id == verified.user_id and bool(receipt.completed_at) != uncertain
        mail = session.scalars(select(EmailDelivery)).one()
        assert mail.body.startswith("An Admin started" if delegated else "The Owner started")
        assert mail.recipient == target.email and mail.kind == "authenticator_reset"
        assert (
            request.code.get_secret_value() not in mail.body
            and setup["secretCode"] not in mail.body
        )
    if not uncertain:
        with db.transaction() as session:
            factor = session.get(AuthDailyFactor, target.id)
            factor.shared = True
            factor.credential_id = uuid4()
            factor.last_used_step = 123
            factor.secret_cipher = b"replacement"
        assert status() == "available"


@pytest.mark.parametrize("role", ["admin", "trainer"])
def test_security_tab_does_not_delegate_reset(auth_service, role, monkeypatch):
    from types import SimpleNamespace

    from app.auth.recovery import reset_authenticator, reset_status

    actor = {
        "role": role,
        "dangerZone": {
            "trainerGrants": True,
            "remuneration": True,
            "trainerRates": True,
            "resetTrainerAuthenticators": role == "trainer",
        },
    }
    monkeypatch.setattr(auth_service, "principal", lambda _: (actor, None))
    with pytest.raises(AuthError, match="cannot reset"):
        reset_authenticator(auth_service, None, "session", SimpleNamespace(role="trainer"))
    with pytest.raises(AuthError, match="cannot reset"):
        reset_status(auth_service, None, "session", "trainer", None)


def test_reset_requires_session_csrf(auth_service, auth_settings, graph):
    from uuid import uuid4

    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.test_auth_sessions import shared_login

    handle, _ = shared_login(auth_service)
    app = create_app(auth_settings)
    with TestClient(app, base_url="https://testserver") as client:
        app.state.auth = auth_service
        client.cookies.set(auth_settings.session_cookie, handle)
        # An application-only release must not expose recovery before IAM activation.
        assert not auth_settings.authenticator_recovery_enabled
        status = client.get(f"/auth/authenticator/status/trainer/{graph['trainer_id']}")
        assert status.status_code == 404 and status.json()["error"]["code"] == "NOT_AVAILABLE"
        body = {
            "profileId": str(graph["trainer_id"]),
            "role": "trainer",
            "email": "trainer@example.test",
            "code": "123456",
            "requestId": str(uuid4()),
        }
        response = client.post(
            "/auth/authenticator/reset", json=body, headers={"Origin": "https://staff.example"}
        )
        assert response.status_code == 403 and response.json()["error"]["code"] == "CSRF_REJECTED"


def test_revoked_during_cognito_read_cannot_commit_reset(auth_service, auth_settings, graph):
    from unittest.mock import Mock
    from uuid import uuid4

    from app.auth.recovery import reset_authenticator, reset_status
    from app.auth.routes import AuthenticatorResetRequest
    from app.models.authentication import AuthenticatorReset
    from app.models.email_delivery import EmailDelivery
    from tests.test_auth_sessions import daily_code

    handle, setup = delegated_login(auth_service, auth_settings)
    _, verified = auth_service.principal(handle)
    db = auth_service.db
    db.sessions.configure(info={"transactional_email_enabled": True})
    with db.transaction() as session:
        trainer = session.get(StaffUser, graph["user_id"])
        identity = StaffIdentity(
            user_id=trainer.id,
            issuer=auth_settings.cognito_issuer,
            subject="trainer-sub",
            provider_username="trainer-login",
        )
        session.add(identity)
        session.flush()
        session.add(AuthAccount(user_id=trainer.id, epoch=1))
    body = AuthenticatorResetRequest(
        profileId=graph["trainer_id"],
        role="trainer",
        email=trainer.email,
        requestId=uuid4(),
        code=daily_code(setup["secretCode"], auth_service.clock()),
    )

    def revoke(*args, **kwargs):
        with db.transaction() as session:
            session.get(StaffUser, verified.user_id).reset_trainer_authenticators = False

    provider = Mock()
    provider.check_reset_target.side_effect = revoke
    with pytest.raises(AuthError, match="cannot reset"):
        reset_authenticator(auth_service, provider, handle, body)
    provider.check_reset_target.assert_called_once()
    provider.remove_authenticator.assert_not_called()
    with pytest.raises(AuthError, match="cannot reset"):
        reset_status(auth_service, provider, handle, "trainer", graph["trainer_id"])
    with db.transaction() as session:
        assert session.get(StaffIdentity, identity.id).status == "active"
        assert not session.get(AuthenticatorReset, body.requestId)
        assert not session.scalar(select(EmailDelivery))
