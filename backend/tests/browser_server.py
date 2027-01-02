"""Test-only real HTTP application with isolated PostgreSQL and S3-compatible storage.

Not copied into the runtime image. No test/reset routes or authorization overrides.
"""

import asyncio
import base64
import json
import os
import secrets
import time
from contextlib import ExitStack, asynccontextmanager, contextmanager
from datetime import date, timedelta
from datetime import time as clock_time
from pathlib import Path
from uuid import UUID, uuid4

import jwt
import psycopg
import uvicorn
from alembic import command
from cryptography.hazmat.primitives.asymmetric import rsa
from psycopg import sql
from pydantic import SecretStr
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse
from starlette.staticfiles import StaticFiles

from app.auth.errors import AuthError
from app.auth.jwt import AccessVerifier
from app.auth.service import AuthService
from app.config import Settings
from app.database import Database
from app.main import create_app
from app.migrations import expected_revisions, migration_config
from app.models.communications import Message, MessageReceipt
from app.models.people import Client, StaffIdentity, StaffUser, Trainer, TrainerAvailability
from app.models.staff import AdminProfile
from app.models.training import (
    ExercisePlanItem,
    ExerciseResult,
    PackageTemplate,
    PackageTemplateRevision,
    PurchasePreference,
)
from app.persistence import acknowledge, add_client, add_purchase
from app.runtime_grants import reconcile
from tests.browser_mail import isolated_mail
from tests.domain_fixtures import person, purchase_parts
from tests.media_fixtures import isolated_media
from tests.test_package_reactivation_review import freeze

PASSWORD = "browser-test-password-only"


class BrowserTrainerEmail:
    """The browser suite owns a local inbox and directory, with no AWS client."""

    def __init__(self, provider):
        self.provider = provider
        self.sent = {}

    def code(self, row):
        return f"{100000 + row.sends:06d}"

    def send(self, address, code, attempt):
        self.sent[address] = code

    def address(self, username, subject):
        assert subject == f"browser-{username}"
        return self.provider.emails[username]

    def update(self, username, email):
        assert email in self.sent
        self.provider.emails[username] = email


class BrowserIdentityProvider:
    """Local signed tokens, validated by the production verifier with a test JWKS."""

    def __init__(self, settings, allowed_users):
        self.settings = settings
        self.allowed_users = allowed_users
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.public = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(self.key.public_key()))
        self.public.update(kid="browser-test-key", alg="RS256", use="sig")
        self.refreshes = {}
        self.emails = {username: f"{username}@example.test" for username in allowed_users}
        self.email_pending = {}
        self.email_sends = {}
        self.passwords = {username: PASSWORD for username in allowed_users}
        self.temporary = {username for username in allowed_users if "-authenroll-" in username}
        self.enrolled = set(allowed_users) - self.temporary
        self.recovery_codes = {}
        self.setup_keys = {}
        if settings.daily_mfa_enabled:
            self.enrolled.discard("owner")

    def begin(self, username, password):
        if username not in self.allowed_users or password != self.passwords[username]:
            raise AuthError("AUTH_FAILED", "Invalid test identity.")
        step = (
            "NEW_PASSWORD_REQUIRED"
            if username in self.temporary
            else ("SOFTWARE_TOKEN_MFA" if username in self.enrolled else "MFA_SETUP")
        )
        return {"ChallengeName": step, "Session": username}

    def _valid_code(self, username, code):
        if username not in self.setup_keys:
            return code == "123456"
        from datetime import UTC, datetime

        from app.auth.daily_totp import match_step

        match_step(self.setup_keys[username], code, datetime.now(UTC))
        return True

    def answer(self, username, step, state, answer):
        if step == "NEW_PASSWORD_REQUIRED" and state == username and username in self.temporary:
            self.passwords[username] = answer
            self.temporary.remove(username)
            return {"ChallengeName": "MFA_SETUP", "Session": username}
        if (
            step == "MFA_SETUP"
            and state == f"verified:{username}"
            and self._valid_code(username, answer)
        ):
            self.enrolled.add(username)
            return self.tokens(username)
        if (
            step != "SOFTWARE_TOKEN_MFA"
            or state != username
            or not self._valid_code(username, answer)
        ):
            raise AuthError("INVALID_CODE", "The code is invalid or expired.", 400)
        return self.tokens(username)

    def associate(self, state):
        if state not in self.allowed_users or state in self.enrolled:
            raise AuthError()
        if self.settings.daily_mfa_enabled:
            from tests.auth_fixtures import new_secret

            self.setup_keys[state] = new_secret()
        return {
            "Session": f"associated:{state}",
            "SecretCode": self.setup_keys.get(state, "ABCDEFGHIJKLMNOP234567"),
        }

    def verify_totp(self, state, code):
        if not state.startswith("associated:") or not self._valid_code(
            state.removeprefix("associated:"), code
        ):
            raise AuthError("INVALID_CODE", "The code is invalid or expired.", 400)
        return "verified:" + state.removeprefix("associated:")

    def change_password(self, access, current, proposed):
        username = self.user(access)["Username"]
        if current != self.passwords[username]:
            raise AuthError()
        self.passwords[username] = proposed

    def forgot(self, username):
        if username not in self.allowed_users:
            raise AuthError()
        self.recovery_codes[username] = "654321"

    def reset(self, username, code, password):
        if self.recovery_codes.get(username) != code:
            raise AuthError("INVALID_CODE", "The code is invalid or expired.", 400)
        self.passwords[username] = password
        del self.recovery_codes[username]

    def tokens(self, username, auth_time=None):
        now = int(time.time())
        claims = {
            "iss": self.settings.cognito_issuer,
            "sub": f"browser-{username}",
            "username": username,
            "client_id": self.settings.cognito_client_id,
            "token_use": "access",
            "scope": "aws.cognito.signin.user.admin",
            "iat": now,
            "auth_time": auth_time if auth_time is not None else now,
            "exp": now + 300,
        }
        refresh = secrets.token_urlsafe(32)
        self.refreshes[refresh] = (username, claims["auth_time"])
        return {
            "AuthenticationResult": {
                "AccessToken": jwt.encode(
                    claims, self.key, algorithm="RS256", headers={"kid": "browser-test-key"}
                ),
                "RefreshToken": refresh,
                "TokenType": "Bearer",
                "ExpiresIn": 300,
            }
        }

    def user(self, access):
        claims = jwt.decode(
            access, self.key.public_key(), algorithms=["RS256"], issuer=self.settings.cognito_issuer
        )
        return {
            "Username": claims["username"],
            "UserMFASettingList": ["SOFTWARE_TOKEN_MFA"]
            if claims["username"] in self.enrolled
            else [],
            "UserAttributes": [
                {"Name": "sub", "Value": claims["sub"]},
                {"Name": "email_verified", "Value": "true"},
                {"Name": "email", "Value": self.emails[claims["username"]]},
            ],
        }

    def request_email_change(self, access, email):
        """Synthetic delivery only; each request invalidates the previous synthetic code."""
        username = self.user(access)["Username"]
        if not email.endswith("@example.test"):
            raise AuthError("INVALID_EMAIL", "Synthetic addresses only.", 422)
        count = self.email_sends.get(username, 0) + 1
        self.email_sends[username] = count
        self.email_pending[username] = (email, f"{100000 + count:06d}")

    def verify_email_change(self, access, code):
        username = self.user(access)["Username"]
        pending = self.email_pending.get(username)
        if pending is None or pending[1] != code:
            raise AuthError("INVALID_CODE", "The code is invalid or expired.", 400)
        self.emails[username] = pending[0]
        del self.email_pending[username]

    def refresh(self, refresh):
        return self.tokens(*self.refreshes[refresh])

    def revoke(self, refresh):
        self.refreshes.pop(refresh, None)

    def close(self):
        self.refreshes.clear()
        self.email_pending.clear()
        self.email_sends.clear()
        self.emails.clear()
        self.passwords.clear()
        self.temporary.clear()
        self.enrolled.clear()
        self.recovery_codes.clear()


class BrowserInvitations:
    """Keep Cognito provisioning and delivery entirely inside this test process."""

    def __init__(self, provider):
        self.provider = provider
        self.remote = {}
        self.sent = set()

    def check_configuration(self):
        """Use the already validated test settings without external discovery."""

    def ensure(self, user_id, name, email):
        """Return one synthetic provider identity for the real persisted staff account."""
        if not email.endswith("@example.test"):
            raise ValueError("Only synthetic browser-test invitation addresses are allowed")
        return self.remote.setdefault(
            user_id,
            {
                "subject": f"browser-{user_id}",
                "username": str(user_id),
                "status": "FORCE_CHANGE_PASSWORD",
            },
        )

    def send(self, user_id, email):
        """Record one local delivery and fail if the application repeats the effect."""
        if (
            user_id not in self.remote
            or user_id in self.sent
            or not email.endswith("@example.test")
        ):
            raise ValueError("Unexpected or repeated test invitation")
        self.sent.add(user_id)
        username = str(user_id)
        self.provider.allowed_users.add(username)
        self.provider.temporary.add(username)
        self.provider.emails[username] = email
        self.provider.passwords[username] = PASSWORD
        return True

    def close(self):
        self.remote.clear()
        self.sent.clear()


def add_navigation_history(session, graph, client, owner_id):
    """Complete 22 non-overlapping bookings in the closed Aug 16–Sep 15, 2020 cycle."""
    # Each purchase books one weekday twice. Stagger the second batch by two weeks.
    for offset in (*range(7), *range(14, 18)):
        start = date(2020, 8, 16) + timedelta(days=offset)
        batch = purchase_parts(graph, start, stage="archived")
        add_purchase(session, *batch, expected_client_version=client.version)
        for booking in batch[3]:
            acknowledge(
                session,
                booking.id,
                booking.version,
                owner_id,
                method="signature",
                signer_name=client.name,
                strokes=[[{"x": 10, "y": 10}, {"x": 30, "y": 30}, {"x": 60, "y": 10}]],
            )


def add_matching_choices(session, owner):
    """Only these two Trainers cover the early window. No Trainer covers Sunday then."""
    for total in (12, 24):
        template = PackageTemplate()
        session.add(template)
        session.flush()
        session.add(
            PackageTemplateRevision(
                template_id=template.id,
                revision=1,
                name=f"Weekly {total}",
                total_sessions=total,
                validity_days=90,
                actor_id=owner.id,
                actor_name=owner.name,
            )
        )
    for name, weekdays in (("Monday", (0,)), ("Twice", (0, 2))):
        trainer = Trainer(
            name=f"Weekly {name}",
            email=f"weekly-{name.lower()}@example.test",
            birthday=date(1985, 1, 1),
            phone_country_code="+65",
            phone_number="91234569",
            gender="Other",
            trainer_type="Strength",
            peak_rate_cents=8000,
            off_peak_rate_cents=5500,
        )
        session.add(trainer)
        session.flush()
        for weekday in weekdays:
            session.add(
                TrainerAvailability(
                    trainer_id=trainer.id,
                    weekday=weekday,
                    starts_at=clock_time(6),
                    ends_at=clock_time(7),
                )
            )


def seed(db, settings):
    with db.transaction() as session:
        users = {
            role: StaffUser(name=f"Browser {role.title()}", email=f"{role}@example.test", role=role)
            for role in ("owner", "admin", "trainer")
        }
        session.add_all(users.values())
        session.flush()
        session.add(
            AdminProfile(
                user_id=users["admin"].id,
                phone_country_code="+65",
                phone_number="91234567",
                birthday=date(1990, 1, 1),
                gender="Other",
            )
        )
        for role, user in users.items():
            session.add(
                StaffIdentity(
                    user_id=user.id,
                    issuer=settings.cognito_issuer,
                    subject=f"browser-{role}",
                    provider_username=role,
                )
            )
        trainer = Trainer(
            user_id=users["trainer"].id,
            name="Browser Trainer",
            email="trainer@example.test",
            birthday=date(1985, 1, 1),
            phone_country_code="+65",
            phone_number="91234569",
            gender="Other",
            trainer_type="Strength",
            peak_rate_cents=8000,
            off_peak_rate_cents=5500,
        )
        session.add(trainer)
        session.flush()
        client = add_client(
            session,
            Client(kind="individual", name="Browser Client", trainer_id=trainer.id),
            [person("Browser Client")],
        )
        template = PackageTemplate()
        session.add(template)
        session.flush()
        session.add(
            PackageTemplateRevision(
                template_id=template.id,
                revision=1,
                name="Two sessions",
                total_sessions=2,
                validity_days=90,
                actor_id=users["owner"].id,
                actor_name=users["owner"].name,
            )
        )
        session.flush()
        add_matching_choices(session, users["owner"])
        # Dates derive from the server's business clock; assertions use returned evidence.
        start = session.scalar(
            text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date")
        ) + timedelta(days=7)
        other_trainer = Trainer(
            name="Other Trainer",
            email="other-trainer@example.test",
            birthday=date(1986, 1, 1),
            phone_country_code="+65",
            phone_number="91234669",
            gender="Other",
            trainer_type="Strength",
            peak_rate_cents=8000,
            off_peak_rate_cents=5500,
        )
        session.add(other_trainer)
        session.flush()
        # The deactivation review must distinguish a free Trainer without saved
        # hours from an inactive one. Neither has a client or upcoming booking.
        for status in ("active", "inactive"):
            session.add(
                Trainer(
                    name=f"Reserve {status.title()}",
                    email=f"reserve-{status}@example.test",
                    birthday=date(1986, 1, 1),
                    phone_country_code="+65",
                    phone_number="91234669",
                    gender="Other",
                    trainer_type="Strength",
                    peak_rate_cents=8000,
                    off_peak_rate_cents=5500,
                    status=status,
                )
            )
        other_person = person("Other Client")
        other_person.email = "other-client@example.test"
        other_person.phone_number = "91234667"
        other_client = add_client(
            session,
            Client(kind="individual", name="Other Client", trainer_id=other_trainer.id),
            [other_person],
        )
        for seeded_client, seeded_trainer in [(client, trainer), (other_client, other_trainer)]:
            graph = {
                "client_id": seeded_client.id,
                "trainer_id": seeded_trainer.id,
                "template_id": template.id,
            }
            purchase, slots, preferences, bookings = purchase_parts(graph, start, stage="current")
            add_purchase(session, purchase, slots, preferences, bookings, expected_client_version=1)

        # Distinct real accounts isolate authentication rate budgets between scenarios.
        # Production rate limits remain intact; each fresh-context check still signs in via UI.
        scopes = (
            "authenroll",
            "authchange",
            "authreset",
            "authnav",
            "navwork",
            "navhistory",
            "navmanage",
            "navcreate",
            "email",
            "emailadmin",
            "emailapproval",
            "emailstale",
            "emailloss",
            "videowrite",
            "videoloss",
            "videostale",
            "videoforeign",
            "videolarge",
            "plan",
            "planadmin",
            "planstale",
            "planloss",
            "planrefresh",
            "outcomerefresh",
            "summaryrefresh",
            "bookingrefresh",
            "planrevoked",
            "plancopy",
            "plancopystale",
            "plancopyloss",
            "outcome",
            "outcomeadmin",
            "outcomestale",
            "outcomeloss",
            "summary",
            "summaryadmin",
            "summarystale",
            "summaryloss",
            "summaryundo",
            "summaryundoapproval",
            "planundo",
            "videoundo",
            "postponeundo",
            "postponeundoproposal",
            "summaryundoloss",
            "summaryundostale",
            "summaryundoforeign",
            "ack",
            "ackadmin",
            "ackstale",
            "ackloss",
            "acklogout",
            "report",
            "reportadmin",
            "reportshareprogress",
            "reportsharesession",
            "reportloss",
            "reportrefresh",
            "reportforeign",
            "pay",
            "paystale",
            "payloss",
            "payrefresh",
            "library",
            "libraryadmin",
            "libraryapproval",
            "librarystale",
            "libraryloss",
            "libraryuploadloss",
            "libraryforeign",
            "handoff",
            "handoffadmin",
            "handoffloss",
            "handoffforeign",
            "handofffuture",
            "changetime",
            "changetimesupervised",
            "changetrainer",
            "changetrainersupervised",
            "changeloss",
            "changestale",
            "resolveavailability",
            "resolveweekly",
            "resolvepostpone",
            "resolveloss",
            "resolvestale",
            "postpone",
            "postponeloss",
            "postponeauto",
            "postponesupervised",
            "bookingopen",
            "booking",
            "bookingloss",
            "bookingconflict",
            "contacts",
            "notes-stale",
            "notes-committed",
            "notes-uncommitted",
            "draft-general",
            "draft-assessment",
            "recover-client",
            "recover-trainer",
            "recover-rates",
            "recover-approvals",
            "recover-package",
            "assessments",
            "lifecycle",
            "packagedelete",
            "packageloss",
            "packagestale",
            "packagerevoke",
            "weekly",
            "assignment",
            "package",
            "renewal",
            "adminpurchase",
            "messages",
            "staff",
            "staffexit",
            "content",
            "retry",
            "create",
            "admincreate",
            "trainercreate",
            "adminapproval",
            "admincatalogue",
            "onboarding",
            "matching",
            "clientsave",
            "journey",
            "interrupted",
            "catalogue",
            "ownerprofile",
            "readcache",
            "returncheck",
        )
        # Five "ack" scopes per device precede Acm. A UUID above every v4 value
        # puts this namesake immediately after the new Admin on page two.
        namesake = StaffUser(
            id=UUID(int=(1 << 128) - 1),
            name="Acm Operations",
            email="existing-operations@example.test",
            role="admin",
        )
        session.add(namesake)
        session.flush()
        session.add(
            AdminProfile(
                user_id=namesake.id,
                phone_country_code="+65",
                phone_number="91234567",
                birthday=date(1990, 1, 1),
                gender="Other",
            )
        )
        allowed_users = {"owner", "admin", "trainer"}
        cohort_owners = {}
        for project in ("desktop-chromium", "phone", "tablet"):
            for scope in scopes:
                for role in ("owner", "admin"):
                    alias = f"{project}-{scope}-{role}"
                    user = StaffUser(
                        name=f"{scope} {role}", email=f"{alias}@example.test", role=role
                    )
                    # Only one navigation Admin has access to pay. Keep the second
                    # account on the normal restricted defaults for comparison.
                    if role == "admin" and scope == "navwork":
                        user.manage_remuneration = True
                    session.add(user)
                    session.flush()
                    session.add(
                        StaffIdentity(
                            user_id=user.id,
                            issuer=settings.cognito_issuer,
                            subject=f"browser-{alias}",
                            provider_username=alias,
                        )
                    )
                    if role == "admin":
                        session.add(
                            AdminProfile(
                                user_id=user.id,
                                phone_country_code="+65",
                                phone_number="91234567",
                                birthday=date(1990, 1, 1),
                                gender="Other",
                            )
                        )
                    allowed_users.add(alias)
                    if role == "owner":
                        cohort_owners[(project, scope)] = user.id

        # Dedicated project/workflow aggregates keep independent browser writers isolated.
        for project in ("desktop-chromium", "phone", "tablet"):
            for purpose in (
                "email",
                "emailadmin",
                "emailapproval",
                "emailstale",
                "emailloss",
                "videowrite",
                "videoloss",
                "videostale",
                "videoforeign",
                "videolarge",
                "plan",
                "planadmin",
                "planstale",
                "planloss",
                "planrefresh",
                "outcomerefresh",
                "summaryrefresh",
                "bookingrefresh",
                "planrevoked",
                "plancopy",
                "plancopystale",
                "plancopyloss",
                "outcome",
                "outcomeadmin",
                "outcomestale",
                "outcomeloss",
                "summary",
                "summaryadmin",
                "summarystale",
                "summaryloss",
                "summaryundo",
                "summaryundoapproval",
                "planundo",
                "videoundo",
                "postponeundo",
                "postponeundoproposal",
                "summaryundoloss",
                "summaryundostale",
                "summaryundoforeign",
                "ack",
                "ackadmin",
                "ackstale",
                "ackloss",
                "acklogout",
                "report",
                "reportadmin",
                "reportshareprogress",
                "reportsharesession",
                "reportloss",
                "reportrefresh",
                "reportforeign",
                "pay",
                "paystale",
                "payloss",
                "payrefresh",
                "handoff",
                "handoffadmin",
                "handoffloss",
                "handoffforeign",
                "handofffuture",
                "changetime",
                "changetimesupervised",
                "changetrainer",
                "changetrainersupervised",
                "changeloss",
                "changestale",
                "resolveavailability",
                "resolveweekly",
                "resolvepostpone",
                "resolveloss",
                "resolvestale",
                "postpone",
                "postponeloss",
                "postponeauto",
                "postponesupervised",
                "bookingopen",
                "booking",
                "bookingloss",
                "bookingconflict",
                "contacts",
                "notes-stale",
                "notes-committed",
                "notes-uncommitted",
                "draft-general",
                "draft-assessment",
                "recover-client",
                "recover-trainer",
                "recover-rates",
                "recover-approvals",
                "recover-package",
                "assessments",
                "lifecycle",
                "packagedelete",
                "packageloss",
                "packagestale",
                "packagerevoke",
                "weekly",
                "assignment",
                "package",
                "renewal",
                "adminpurchase",
                "messages",
                "staff",
                "staffscroll",
                "staffexit",
                "assignmentcover",
                "staffcover",
                "onboardingcover",
                "clientsave",
                "returncheck",
                "navwork",
                "navhistory",
                "availability",
            ):
                label = f"{project} {purpose}"
                cohort_trainer = Trainer(
                    name=label + " Trainer",
                    email=f"{project}-{purpose}-trainer@example.test",
                    birthday=date(1985, 1, 1),
                    phone_country_code="+65",
                    phone_number="91234569",
                    gender="Other",
                    trainer_type="Strength",
                    peak_rate_cents=8000,
                    off_peak_rate_cents=5500,
                )
                if purpose.startswith(
                    (
                        "email",
                        "resolve",
                        "change",
                        "plan",
                        "video",
                        "outcome",
                        "summary",
                        "ack",
                        "report",
                        "pay",
                        "handoff",
                    )
                ) or purpose in {
                    "availability",
                    "clientsave",
                    "returncheck",
                    "navwork",
                    "navhistory",
                    "staffexit",
                    "packagestale",
                    "packagerevoke",
                    "postponeauto",
                    "postponesupervised",
                    "postponeundoproposal",
                }:
                    alias = f"{project}-{purpose}"
                    allowed_users.add(alias)
                    account = StaffUser(name=label, email=f"{alias}@example.test", role="trainer")
                    session.add(account)
                    session.flush()
                    session.add(
                        StaffIdentity(
                            user_id=account.id,
                            issuer=settings.cognito_issuer,
                            subject=f"browser-{alias}",
                            provider_username=alias,
                        )
                    )
                    cohort_trainer.user_id = account.id
                    cohort_trainer.email = account.email
                if purpose in {
                    "postponeauto",
                    "postponeundoproposal",
                    "changetime",
                    "changetrainer",
                    "changeloss",
                    "changestale",
                } or purpose.startswith("summaryundo"):
                    cohort_trainer.approve_availability = False
                    cohort_trainer.approve_weekly_schedule = False
                    cohort_trainer.approve_session_time = False
                    cohort_trainer.approve_session_trainer = False
                session.add(cohort_trainer)
                session.flush()
                for weekday in range(7):
                    session.add(
                        TrainerAvailability(
                            trainer_id=cohort_trainer.id,
                            weekday=weekday,
                            starts_at=clock_time(8),
                            ends_at=clock_time(20),
                        )
                    )
                if purpose.startswith("change") or purpose == "planrevoked":
                    alias = f"{project}-{purpose}-replacement"
                    allowed_users.add(alias)
                    replacement_user = StaffUser(
                        name=label + " Replacement", email=f"{alias}@example.test", role="trainer"
                    )
                    session.add(replacement_user)
                    session.flush()
                    session.add(
                        StaffIdentity(
                            user_id=replacement_user.id,
                            issuer=settings.cognito_issuer,
                            subject=f"browser-{alias}",
                            provider_username=alias,
                        )
                    )
                    session.add(
                        Trainer(
                            name=replacement_user.name,
                            email=replacement_user.email,
                            user_id=replacement_user.id,
                            gender="Other",
                            phone_country_code="+65",
                            phone_number="91234568",
                            trainer_type="Strength",
                            peak_rate_cents=8000,
                            off_peak_rate_cents=5500,
                        )
                    )
                cohort_person = person(label)
                cohort_person.email = f"{project}-{purpose}-client@example.test"
                cohort_client = add_client(
                    session,
                    Client(kind="individual", name=label, trainer_id=cohort_trainer.id),
                    [cohort_person],
                )
                if purpose.endswith("cover"):
                    continue
                graph = {
                    "client_id": cohort_client.id,
                    "trainer_id": cohort_trainer.id,
                    "template_id": template.id,
                }
                purchase, slots, preferences, bookings = purchase_parts(
                    graph,
                    start - timedelta(days=6)
                    if purpose == "navwork"  # Tomorrow stays in the first rolling week.
                    else (start.replace(day=1) - timedelta(days=45)).replace(day=16)
                    if purpose.startswith("pay")
                    else start - timedelta(days=8)
                    if purpose.startswith("summaryundo")
                    else start - timedelta(days=14)
                    if (
                        purpose.startswith(("outcome", "summary", "ack", "report"))
                        or (purpose.startswith("handoff") and purpose != "handofffuture")
                    )
                    else start,
                    stage="current",
                )
                if purpose == "staffexit":
                    # Overlap Other Trainer's 10:00–11:00 bookings by half an hour.
                    slot = slots[0]
                    slot.starts_at = slot.purchased_starts_at = clock_time(10, 30)
                    slot.ends_at = slot.purchased_ends_at = clock_time(11, 30)
                    for booking in bookings:
                        booking.starts_at, booking.ends_at = slot.starts_at, slot.ends_at
                if purpose in {"renewal", "adminpurchase"}:
                    preferences.append(
                        PurchasePreference(
                            weekday=start.weekday(),
                            starts_at=clock_time(9),
                            ends_at=clock_time(12),
                        )
                    )
                add_purchase(
                    session, purchase, slots, preferences, bookings, expected_client_version=1
                )
                if purpose == "navhistory":
                    add_navigation_history(
                        session, graph, cohort_client, cohort_owners[(project, purpose)]
                    )
                if purpose in {"staff", "staffscroll"}:
                    # Keep the ten-row scroll case independent of the twelve-row
                    # pagination journey. Each purchase adds two distinct weeks.
                    count = 12 if purpose == "staff" else 10
                    for week in range(2, count, 2):
                        batch = purchase_parts(graph, start + timedelta(weeks=week))
                        add_purchase(session, *batch, expected_client_version=cohort_client.version)
                if purpose.startswith("video"):
                    session.add(
                        ExercisePlanItem(
                            session_id=bookings[0].id,
                            position=1,
                            name="Recorded squat",
                            weight="12 kg",
                            reps="8",
                            rounds="3",
                            rest="60s",
                        )
                    )
                if purpose.startswith(("outcome", "summary", "report")):
                    plan = ExercisePlanItem(
                        session_id=bookings[0].id,
                        position=1,
                        name="Measured squat",
                        weight="12 kg",
                        reps="8",
                        rounds="3",
                        rest="60s",
                    )
                    session.add(plan)
                    session.flush()
                    if purpose.startswith(("summary", "report")) or purpose == "outcomeadmin":
                        session.add(
                            ExerciseResult(
                                session_id=bookings[0].id,
                                plan_item_id=plan.id,
                                name="Measured squat",
                                load_kg=12,
                                reps=8,
                                sets=3,
                            )
                        )
                        bookings[0].trainer_comments = "Recorded before summary"
                        session.flush()
                    acknowledge(
                        session,
                        bookings[0].id,
                        bookings[0].version,
                        cohort_owners[(project, purpose)],
                        method="signature",
                        signer_name=label,
                        strokes=[[{"x": 10, "y": 10}, {"x": 30, "y": 30}, {"x": 60, "y": 10}]],
                    )
                if purpose.startswith("handoff"):
                    bookings[0].client_summary = "Prepared session PDF summary"
                if purpose.startswith("pay"):
                    for booking in bookings:
                        acknowledge(
                            session,
                            booking.id,
                            booking.version,
                            cohort_owners[(project, purpose)],
                            method="signature",
                            signer_name=label,
                            strokes=[[{"x": 10, "y": 10}, {"x": 30, "y": 30}, {"x": 60, "y": 10}]],
                        )
                if purpose == "bookingopen":
                    bookings[1].schedule_state = "open"
                    bookings[1].training_date = None
                    bookings[1].starts_at = bookings[1].ends_at = None
                    bookings[1].session_number = bookings[1].schedule_slot_id = None
                if purpose == "package":
                    freeze(session, {"owner_id": users["owner"].id}, purchase)
                if purpose in {"messages", "navwork"}:
                    recipient = "navhistory" if purpose == "navwork" else purpose
                    notice = Message(
                        kind="renewal",
                        title=label + " renewal",
                        body="Two sessions remain",
                        client_id=cohort_client.id,
                        purchase_id=purchase.id,
                        actor_id=users["owner"].id,
                        actor_name=users["owner"].name,
                    )
                    session.add(notice)
                    session.flush()
                    session.add(
                        MessageReceipt(
                            message_id=notice.id, user_id=cohort_owners[(project, recipient)]
                        )
                    )

        return allowed_users


class WorkerApplications:
    """Dispatch test workers to separate real applications/databases, never shared catalogues."""

    def __init__(self, health, factory):
        self.health, self.factory, self.workers = health, factory, {}
        self.pending = {}
        self.creation_lock = asyncio.Lock()

    async def create_worker(self, key):
        """Serialize owned ExitStack setup without blocking existing HTTP applications."""
        try:
            async with self.creation_lock:
                self.workers[key] = await run_in_threadpool(
                    self.factory, **({"daily_mfa": True} if key[1] else {})
                )
                return self.workers[key]
        finally:
            self.pending.pop(key, None)

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            await self.health(scope, receive, send)
            return
        headers = dict(scope.get("headers", []))
        key = headers.get(b"x-fitfinity-browser-worker", b"")
        if not key and scope.get("path") == "/health/ready":
            await self.health(scope, receive, send)
            return
        if not key.isdigit() or len(key) > 3 or int(key) > 255:
            await JSONResponse({"error": "A bounded test worker identity is required"}, 400)(
                scope, receive, send
            )
            return
        daily = headers.get(b"x-fitfinity-browser-daily-mfa", b"false")
        if daily not in {b"false", b"true"}:
            await JSONResponse({"error": "Unknown test authentication configuration"}, 400)(
                scope, receive, send
            )
            return
        key = (int(key), daily == b"true")
        if key not in self.workers:
            if key not in self.pending and len(self.workers) + len(self.pending) >= 64:
                await JSONResponse({"error": "Test worker capacity exceeded"}, 503)(
                    scope, receive, send
                )
                return
            # Reserve before yielding: concurrent first requests share one allocation.
            if key not in self.pending:
                self.pending[key] = asyncio.create_task(self.create_worker(key))
            await asyncio.shield(self.pending[key])
        await self.workers[key](scope, receive, send)


@contextmanager
def browser_app(control, *, daily_mfa=False):
    """Own one migrated database, real application and local Cognito substitutes."""
    name = "fitfinity_test_browser_" + uuid4().hex
    dsn = control.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(dsn, autocommit=True) as connection:
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    db = None
    runtime_role = "fitfinity_browser_" + uuid4().hex
    runtime_password = secrets.token_urlsafe(32)
    role_created = False
    try:
        settings = Settings(
            _env_file=None,
            environment="test",
            log_level="WARNING",
            database_url=control.set(database=name).render_as_string(hide_password=False),
            auth_enabled=True,
            daily_mfa_enabled=daily_mfa,
            auth_session_hours=87600 if daily_mfa else 24,
            staff_invitations_enabled=True,
            transactional_email_enabled=True,
            email_sender="sender@example.test",
            email_dispatch_secret_arn="arn:aws:secretsmanager:ap-southeast-1:123456789012:secret:synthetic/test/email-dispatch-aBc123",
            staff_email_corrections_enabled=True,
            staff_portal_url="https://staff.example.test/",
            cognito_pool_id="ap-southeast-1_BrowserTest",
            cognito_client_id="browsertest123",
            cognito_client_secret="browser_test_client_secret_value",
            auth_encryption_keys=[base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()],
            auth_cookie_secure=False,
            auth_origins=["http://127.0.0.1:4180", "https://staff.example.test"],
            allowed_hosts=["127.0.0.1", "localhost"],
        )
        engine = create_engine(settings.database_url.get_secret_value())
        try:
            with engine.connect() as connection:
                config = migration_config()
                config.attributes["connection"] = connection
                command.upgrade(config, "head")
        finally:
            engine.dispose()
        db = Database(settings)
        allowed_users = seed(db, settings)
        with db.engine.begin() as connection:
            with connection.connection.driver_connection.cursor() as cursor:
                cursor.execute(
                    sql.SQL("CREATE ROLE {} LOGIN NOINHERIT PASSWORD {}").format(
                        sql.Identifier(runtime_role), sql.Literal(runtime_password)
                    )
                )
                cursor.execute(
                    sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(sql.Identifier(name))
                )
                cursor.execute(
                    sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(
                        sql.Identifier(name), sql.Identifier(runtime_role)
                    )
                )
                cursor.execute(
                    sql.SQL("GRANT USAGE ON SCHEMA public TO {}").format(
                        sql.Identifier(runtime_role)
                    )
                )
            reconcile(
                connection,
                expected_migrator=control.username,
                target_revision=next(iter(expected_revisions())),
                runtime_role=runtime_role,
                apply=True,
            )
        role_created = True
        db.close()
        settings = settings.model_copy(
            update={
                "database_url": SecretStr(
                    control.set(
                        database=name, username=runtime_role, password=runtime_password
                    ).render_as_string(hide_password=False)
                )
            }
        )
        db = Database(settings)
        provider = BrowserIdentityProvider(settings, allowed_users)
        app = create_app(settings)

        app.state.database = db
        app.state.expected_revisions = expected_revisions()
        app.state.auth = AuthService(
            db,
            settings,
            provider,
            AccessVerifier(settings, fetch=lambda _: {"keys": [provider.public]}),
        )
        app.state.invitations = BrowserInvitations(provider)
        app.state.trainer_email = BrowserTrainerEmail(provider)

        @asynccontextmanager
        async def lifespan(app):
            # Resources belong to the surrounding context, including worker apps.
            yield

        app.router.lifespan_context = lifespan
        site = Path(os.environ.get("FITFINITY_BROWSER_SITE", "/browser-site"))
        app.mount("/", StaticFiles(directory=site, html=True), name="browser-site")
        try:
            with isolated_media(os.environ["FITFINITY_BROWSER_MEDIA_ENDPOINT"]) as (store, bucket):
                app.state.media = store
                settings.media_bucket = bucket
                yield app
        finally:
            provider.close()
            app.state.invitations.close()
    finally:
        if db:
            db.close()
        with psycopg.connect(dsn, autocommit=True) as connection:
            connection.execute(
                sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name))
            )
            if role_created:
                connection.execute(sql.SQL("DROP ROLE {}").format(sql.Identifier(runtime_role)))


def main():
    control = make_url(os.environ["FITFINITY_TEST_DATABASE_URL"])
    if (
        control.drivername != "postgresql+psycopg"
        or control.database != "fitfinity_test"
        or control.host != "test-db"
        or control.username != "fitfinity_test"
        or control.port not in (None, 5432)
        or control.query
    ):
        raise ValueError("Only the isolated fitfinity_test Docker control database is allowed")
    if os.environ.get("FITFINITY_ENVIRONMENT") != "test":
        raise ValueError("Browser harness requires explicit test environment")
    with ExitStack() as resources:
        resources.enter_context(isolated_mail())

        def factory(*, daily_mfa=False):
            return resources.enter_context(browser_app(control, daily_mfa=daily_mfa))

        applications = WorkerApplications(factory(), factory)
        uvicorn.run(applications, host="0.0.0.0", port=4180, access_log=False, log_level="warning")


if __name__ == "__main__":
    main()
