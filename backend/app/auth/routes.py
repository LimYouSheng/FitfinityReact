"""JSON-only cookie authentication; exact origins and session-bound CSRF for mutations."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, SecretStr, TypeAdapter, field_validator
from starlette.responses import JSONResponse

from app.api.schemas import (
    ERROR_RESPONSES,
    AuthChallenge,
    AuthPolicy,
    DailyMfaVerified,
    PasswordChanged,
    PasswordReset,
    RecoveryStarted,
    Refreshed,
    SessionBootstrap,
    SessionInfo,
    SignedIn,
    SignedOut,
)
from app.api.validation import valid_text
from app.auth.daily_mfa import DailyMfa
from app.auth.errors import AuthError
from app.auth.recovery import reset_authenticator, reset_status
from app.auth.security import require_csrf
from app.auth.service import AuthResult

router = APIRouter(tags=["staff authentication"], responses=ERROR_RESPONSES)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


def login_email(value):
    # Keep single-label domains supported for established sign-ins.
    address = value.strip()
    if (
        not valid_text(value, 320, required=True)
        or address.count("@") != 1
        or address.startswith("@")
        or address.endswith("@")
        or any(char.isspace() for char in address)
    ):
        raise ValueError("Invalid login address")
    return value


class SignIn(Input):
    email: str = Field(min_length=3, max_length=320)
    _email = field_validator("email")(login_email)
    password: SecretStr = Field(min_length=1, max_length=256)


class Challenge(Input):
    code: SecretStr | None = Field(default=None, max_length=6)
    newPassword: SecretStr | None = Field(default=None, max_length=128)


class SignOut(Input):
    allSessions: bool = Field(default=False, strict=True)


class ChangePassword(Input):
    currentPassword: SecretStr = Field(min_length=1, max_length=256)
    newPassword: SecretStr = Field(min_length=15, max_length=128)


class ForgotPassword(Input):
    email: str = Field(min_length=3, max_length=320)
    _email = field_validator("email")(login_email)


class ResetPassword(Input):
    code: SecretStr = Field(min_length=1, max_length=64)
    newPassword: SecretStr = Field(min_length=15, max_length=128)

    @field_validator("code")
    @classmethod
    def recovery_code(cls, value):
        code = value.get_secret_value()
        if not valid_text(code, 64, required=True) or any(char.isspace() for char in code):
            raise ValueError("Invalid recovery code")
        return value


class DailyMfaCode(Input):
    code: SecretStr = Field(min_length=6, max_length=6)
    requestId: UUID


class AuthenticatorResetRequest(DailyMfaCode):
    profileId: UUID
    role: Literal["admin", "trainer"]
    email: str = Field(min_length=3, max_length=320)


class AuthenticatorResetResult(Input):
    completedAt: datetime


@router.get(
    "/auth/authenticator/status/{role}/{profile_id}",
    response_model=Literal["available", "setup_pending", "unconfirmed", "unavailable"],
    operation_id="staffAuthenticatorStatus",
    description="Owners may check Admins and Trainers. Delegated Admins may check Trainers only.",
)
def staff_authenticator_status(
    role: Literal["admin", "trainer"], profile_id: UUID, request: Request
):
    handle = _handle(request)
    settings = request.app.state.auth_settings
    if not settings.authenticator_recovery_enabled:
        raise AuthError("NOT_AVAILABLE", "Authenticator recovery is not available.", 404)
    return reset_status(
        request.app.state.auth, request.app.state.invitations, handle, role, profile_id
    )


@router.post(
    "/auth/authenticator/reset",
    response_model=AuthenticatorResetResult,
    operation_id="staffResetAuthenticator",
    description=(
        "Owners may reset Admins and Trainers. Delegated Admins may reset Trainers only. "
        "Verify the caller’s fresh code, revoke the target login and require new MFA setup."
    ),
)
def staff_reset_authenticator(body: AuthenticatorResetRequest, request: Request):
    handle = _handle(request, csrf=True)
    settings = request.app.state.auth_settings
    if not settings.authenticator_recovery_enabled:
        raise AuthError("NOT_AVAILABLE", "Contact support to reset an authenticator.", 404)
    return reset_authenticator(request.app.state.auth, request.app.state.invitations, handle, body)


def _daily_mfa(request):
    if not request.app.state.auth_settings.daily_mfa_enabled:
        raise AuthError("NOT_AVAILABLE", "Daily authenticator setup is not available.", 404)
    return DailyMfa(request.app.state.auth)


@router.post(
    "/auth/daily-mfa/verify",
    response_model=DailyMfaVerified,
    operation_id="staffDailyMfaVerify",
    description="Consume an unused daily authenticator code for only the current session.",
)
def verify_daily_mfa(body: DailyMfaCode, request: Request):
    handle = _handle(request, csrf=True)
    result = _daily_mfa(request).verify(handle, body.code.get_secret_value(), body.requestId)
    return _response(request, AuthResult(result), DailyMfaVerified)


def _handle(request, *, flow=False, csrf=False):
    settings = request.app.state.auth_settings
    name = settings.flow_cookie if flow else settings.session_cookie
    # Reject duplicate cookie names rather than depend on cookie-parser ordering.
    values = [
        part.strip().split("=", 1)
        for part in request.headers.get("cookie", "").split(";")
        if "=" in part
    ]
    if sum(key == name for key, _ in values) != 1:
        raise AuthError("SESSION_EXPIRED", "Your session has ended. Sign in again.")
    handle = request.cookies.get(name)
    if csrf:
        require_csrf(handle, request.headers.get("x-csrf-token"))
    return handle


def _response(request, result, model):
    adapter = TypeAdapter(model)
    body = adapter.validate_python(result.body)
    response = JSONResponse(adapter.dump_python(body, mode="json", exclude_unset=True))
    settings = request.app.state.auth_settings
    options = {
        "path": "/",
        "secure": settings.auth_cookie_secure,
        "httponly": True,
        "samesite": "lax",
    }
    # Revocation/flow consumption is authoritative in the service. Shared cookie deletion
    # cannot compare the browser's current handle and could erase a newer login or flow.
    for name, handle in [
        (settings.session_cookie, result.session_handle),
        (settings.flow_cookie, result.flow_handle),
    ]:
        if handle:
            remaining = max(0, int((result.expires_at - datetime.now(UTC)).total_seconds()))
            response.set_cookie(name, handle, max_age=remaining, **options)
    return response


@router.get("/auth/policy", response_model=AuthPolicy, operation_id="staffAuthPolicy")
def policy():
    return {
        "password": {
            "minimumLength": 15,
            "maximumLength": 128,
            "spacesAllowed": False,
            "requiresCharacterMix": False,
            "scheduledRotation": False,
        },
        "mfa": {"required": True, "method": "totp"},
        "recovery": "verified_email",
    }


@router.post("/auth/sign-in", response_model=AuthChallenge, operation_id="staffSignIn")
def sign_in(body: SignIn, request: Request):
    return _response(
        request,
        request.app.state.auth.sign_in(body.email, body.password.get_secret_value()),
        AuthChallenge,
    )


@router.post(
    "/auth/challenge", response_model=AuthChallenge | SignedIn, operation_id="staffChallenge"
)
def challenge(body: Challenge, request: Request):
    return _response(
        request,
        request.app.state.auth.challenge(
            _handle(request, flow=True),
            code=body.code.get_secret_value() if body.code else None,
            new_password=body.newPassword.get_secret_value() if body.newPassword else None,
        ),
        AuthChallenge | SignedIn,
    )


@router.get("/me", response_model=SessionInfo, operation_id="staffMe")
def me(request: Request):
    return _response(request, request.app.state.auth.me(_handle(request)), SessionInfo)


@router.get("/auth/session", response_model=SessionBootstrap, operation_id="staffSessionBootstrap")
def session_bootstrap(request: Request):
    return _response(request, request.app.state.auth.bootstrap(_handle(request)), SessionBootstrap)


@router.post("/auth/refresh", response_model=Refreshed, operation_id="staffRefresh")
def refresh(body: Input, request: Request):
    return _response(
        request, request.app.state.auth.refresh(_handle(request, csrf=True)), Refreshed
    )


@router.post("/auth/sign-out", response_model=SignedOut, operation_id="staffSignOut")
def sign_out(body: SignOut, request: Request):
    return _response(
        request,
        request.app.state.auth.sign_out(_handle(request, csrf=True), body.allSessions),
        SignedOut,
    )


@router.post(
    "/auth/change-password", response_model=PasswordChanged, operation_id="staffChangePassword"
)
def change_password(body: ChangePassword, request: Request):
    return _response(
        request,
        request.app.state.auth.change_password(
            _handle(request, csrf=True),
            body.currentPassword.get_secret_value(),
            body.newPassword.get_secret_value(),
        ),
        PasswordChanged,
    )


@router.post(
    "/auth/forgot-password", response_model=RecoveryStarted, operation_id="staffForgotPassword"
)
def forgot_password(body: ForgotPassword, request: Request):
    return _response(request, request.app.state.auth.forgot_password(body.email), RecoveryStarted)


@router.post(
    "/auth/reset-password", response_model=PasswordReset, operation_id="staffResetPassword"
)
def reset_password(body: ResetPassword, request: Request):
    return _response(
        request,
        request.app.state.auth.reset_password(
            _handle(request, flow=True),
            body.code.get_secret_value(),
            body.newPassword.get_secret_value(),
        ),
        PasswordReset,
    )
