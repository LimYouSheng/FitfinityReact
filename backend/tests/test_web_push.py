"""Session-bound Web Push. Synthetic endpoints and cryptographic test keys only."""

import json
from unittest.mock import Mock
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import select

from app.alerts import EVENTS, stage
from app.api.messages import scope
from app.authorization import Principal
from app.email_delivery import dispatch_one, enqueue
from app.email_provider import DeliveryFailure
from app.models.communications import Message, MessageReceipt
from app.models.push import PushDevice, PushPolicy
from app.push_delivery import capture, dispatch, enabled
from app.web_push import WebPush, encode, endpoint_origin, public_bytes
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_admin_management import change
from tests.test_staff_api import api as api


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/a",
        "https://fcm.googleapis.com@localhost/send",
        "https://fcm.googleapis.com.other.test/a",
        "https://fcm.googleapis.com:8443/a",
        "https://127.0.0.1/a",
        "https://fcm.googleapis.com/fcm/send/a\r\nX: a",
    ],
)
def test_reject_untrusted_push_endpoints(endpoint):
    with pytest.raises(ValueError):
        endpoint_origin(endpoint)


def key():
    return ec.generate_private_key(ec.SECP256R1())


@pytest.fixture
def receiver(domain_db, auth_service, monkeypatch):
    """Terminate the HTTPS request locally and decrypt using only the recipient secret."""
    server, browser = key(), key()
    domain_db.push = WebPush(
        encode(server.private_numbers().private_value.to_bytes(32, "big")),
        "mailto:ops@example.test",
    )
    domain_db.push_vault = auth_service.vault
    domain_db.sessions.configure(info={"push_configured": True})
    secret = uuid4().bytes
    payloads = []

    def receive(method, path, value, headers):
        assert method == "POST" and path == "/fcm/send/synthetic"
        assert headers["TTL"] == "300"
        token, public = headers["Authorization"].removeprefix("vapid t=").split(", k=")
        assert public == encode(public_bytes(server))
        assert (
            jwt.decode(
                token,
                server.public_key(),
                algorithms=["ES256"],
                audience="https://fcm.googleapis.com",
            )["sub"]
            == "mailto:ops@example.test"
        )
        salt, sender = value[:16], value[21:86]
        shared = browser.exchange(
            ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender)
        )
        info = b"WebPush: info\0" + public_bytes(browser) + sender
        material = HKDF(hashes.SHA256(), 32, secret, info).derive(shared)

        def derive(label, size):
            return HKDF(hashes.SHA256(), size, salt, b"Content-Encoding: " + label + b"\0").derive(
                material
            )

        decoded = AESGCM(derive(b"aes128gcm", 16)).decrypt(derive(b"nonce", 12), value[86:], None)
        assert decoded[-1:] == b"\x02"
        payloads.append(json.loads(decoded[:-1]))

    server_io = Mock()
    server_io.request.side_effect = receive
    server_io.getresponse.return_value.status = 201
    monkeypatch.setattr("app.web_push.HTTPSConnection", Mock(return_value=server_io))
    return (
        payloads,
        server_io,
        {
            "endpoint": "https://fcm.googleapis.com/fcm/send/synthetic",
            "keys": {"p256dh": encode(public_bytes(browser)), "auth": encode(secret)},
            "applicationServerKey": domain_db.push.public,
        },
    )


def enable(db, events):
    with db.transaction() as session:
        policy = session.get(PushPolicy, True)
        policy.enabled = True
        policy.events = events


def subscribe(api, device, status=200):
    response = api.post(
        "/api/portal/device", json=device, headers={"Idempotency-Key": str(uuid4())}
    )
    assert response.status_code == status, response.text
    return response.json()


def feed(api, cursor=None):
    response = api.get("/api/portal/alerts", params={"cursor": cursor} if cursor else {})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.database
def test_owner_edit_notifies_only_active_admin_once(
    api, domain_db, receiver, invitations, auth_service, auth_settings, fake_cognito, monkeypatch
):
    from app.message_socket import MessageSocket

    sent, connection, device = receiver
    identity = create_admin(api).json()["id"]
    owner = (
        dict(api.cookies),
        api.headers["X-CSRF-Token"],
        fake_cognito.claims,
        fake_cognito.user_changes,
    )
    login_admin(api, auth_service, auth_settings, fake_cognito, identity)
    assert feed(api)["publicKey"] is None
    subscribe(api, device, 409)
    enable(domain_db, {"permissions": {"admin": True, "owner": True}})
    binding = subscribe(api, device)
    start = feed(api)
    assert start["bindings"] == [binding["binding"]] and not start["messages"]
    with domain_db.transaction() as session:
        assert b"synthetic" not in session.scalar(select(PushDevice)).sealed
    check_admin_delivery(domain_db, identity, receiver)
    enable(domain_db, {"permissions": {"admin": True, "owner": True}})
    api.cookies.clear()
    api.cookies.update(owner[0])
    api.headers["X-CSRF-Token"], fake_cognito.claims, fake_cognito.user_changes = owner[1:]
    owner_start = feed(api)
    assert owner_start["publicKey"] is None
    path = f"/api/staff/admins/{identity}"
    record = api.get(path).json()
    client = Mock()
    monkeypatch.setattr(domain_db, "socket", MessageSocket("1234567890", "ap-southeast-1", client))
    controls = record["approvalNeeded"]
    controls["content"] = not controls["content"]
    body = {
        "operation": "approvals",
        "expectedVersion": record["version"],
        "approvalNeeded": controls,
    }
    token = uuid4()
    assert change(api, identity, body, token).status_code == 200
    assert change(api, identity, body, token).status_code == 200
    assert len(sent) == 1 and connection.request.call_count == 1
    client.put_item.assert_called_once()
    assert len(client.put_item.call_args.kwargs["Item"]["channels"]["SS"]) == 2
    client.reset_mock()
    assert sent[0]["title"] == "Permissions updated" and sent[0]["binding"] == binding["binding"]
    assert sent[0]["body"] == "Sign in to OneFitfinity to review your access."
    first = feed(api, owner_start["cursor"])
    assert first["messages"] == []
    with domain_db.transaction() as session:
        copies = session.execute(
            select(Message.id, MessageReceipt.read_at)
            .join(MessageReceipt, MessageReceipt.message_id == Message.id)
            .where(Message.kind == "admin_permissions")
        ).all()
        assert len(copies) == 2
        assert {str(uid) for uid, read_at in copies if read_at is None} == {sent[0]["id"]}
    assert not feed(api, first["cursor"])["messages"]
    assert not feed(api, start["cursor"])["messages"]
    record = api.get(path).json()
    record["dangerZone"]["trainerRates"] = True
    body.update(expectedVersion=record["version"], dangerZone=record["dangerZone"])
    assert change(api, identity, body).status_code == 200
    assert len(sent) == 1
    # The second operation revoked the Admin session. Only the Owner remains eligible.
    assert len(client.put_item.call_args.kwargs["Item"]["channels"]["SS"]) == 1


@pytest.mark.database
@pytest.mark.parametrize("state", ["failed", "unknown"])
def test_terminal_problem_is_private_even_for_owner(api, domain_db, graph, state, receiver):
    sent, _, device = receiver
    event = "email_" + state
    enable(domain_db, {event: {"owner": True}})
    subscribe(api, device)
    cursor = feed(api)["cursor"]
    with domain_db.transaction() as session:
        session.info["transactional_email_enabled"] = True
        enqueue(
            session,
            "one",
            "password_changed",
            "owner@example.test",
            {},
            initiator=graph["owner_id"],
        )
    provider = Mock()
    provider.send.side_effect = DeliveryFailure(state, "provider")
    assert dispatch_one(domain_db, provider)["state"] == state
    assert dispatch_one(domain_db, provider) is None
    assert len(sent) == 1 and feed(api, cursor)["messages"] == [sent[0]["id"]]
    with domain_db.transaction() as session:
        admin = Principal(uuid4(), "Other", "admin", None)
        assert session.scalar(select(Message).where(scope(admin), Message.kind == event)) is None
        assert session.get(Message, sent[0]["id"]).title == EVENTS[event][1] + " · Password changed"


def test_flags_must_be_explicit_and_cannot_broaden_roles():
    for event in ("session_completed", "session_no_show", "session_corrected"):
        flags = {event: {"owner": True, "admin": True}}
        assert not enabled(flags, event, "trainer")
        flags[event]["trainer"] = True
        assert all(enabled(flags, event, role) for role in ("owner", "admin", "trainer"))
    for event, (roles, title, body) in EVENTS.items():
        for copy in (title, body):
            assert "fitfinity" not in copy.replace("OneFitfinity", "").casefold(), event
        for role in ("admin", "trainer", "owner", "client"):
            assert enabled({event: {role: True}}, event, role) == (role in roles)
            for flags in ({}, {event: {role: 1}}, {event: True}, {event: {role: False}}):
                assert not enabled(flags, event, role)


def problem(session, owner):
    notice = Message(
        actor_id=owner, actor_name="Owner", kind="email_failed", title="Problem", body="Private"
    )
    session.add(notice)
    session.flush()
    session.add(MessageReceipt(message_id=notice.id, user_id=owner))
    stage(session, notice, "email_failed")
    stage(session, notice, "email_failed")


@pytest.mark.database
def test_rollback_policy_change_rebinding_expiry_and_gone(api, domain_db, graph, receiver):
    sent, connection, device = receiver
    flags = {"email_failed": {"owner": True}}
    enable(domain_db, flags)
    subscribe(api, device)
    with pytest.raises(ValueError), domain_db.transaction() as session:
        problem(session, graph["owner_id"])
        raise ValueError()

    def batch():
        with domain_db.transaction() as session:
            problem(session, graph["owner_id"])
            return capture(session, domain_db.push_hours)

    import time

    first = batch()
    assert len(first) == 1
    enable(domain_db, {})
    enable(domain_db, flags)
    dispatch(domain_db, first, time.monotonic() + 5)
    second = batch()
    subscribe(api, device)
    dispatch(domain_db, second, time.monotonic() + 5)
    dispatch(domain_db, batch(), time.monotonic() - 1)
    assert not sent
    connection.getresponse.return_value.status = 410
    last = batch()
    dispatch(domain_db, last, time.monotonic() + 5)
    dispatch(domain_db, last, time.monotonic() + 5)
    assert len(sent) == 1 and not feed(api)["bindings"]


@pytest.mark.database
def test_alert_cursor_accounts_for_out_of_order_commits(api, domain_db, graph, database_settings):
    from app.database import Database

    before = api.get("/api/portal/initial").json()["alerts"]
    assert not before["messages"]
    from contextlib import closing

    with closing(Database(database_settings)) as other, other.transaction() as earlier:
        problem(earlier, graph["owner_id"])
        with domain_db.transaction() as later:
            problem(later, graph["owner_id"])
        middle = feed(api, before["cursor"])
        assert len(middle["messages"]) == 1
    end = feed(api, middle["cursor"])
    assert len(end["messages"]) == 1 and end["messages"] != middle["messages"]
    assert not feed(api, end["cursor"])["messages"]


@pytest.mark.database
def test_socket_ticket_and_committed_wakes(api, domain_db, graph, monkeypatch):
    from app.api.package_notice import package_notice
    from app.message_socket import MessageSocket
    from app.models.communications import SessionEvent
    from app.models.people import StaffUser

    def connect():
        return api.post("/api/portal/socket", json={}, headers={"Idempotency-Key": str(uuid4())})

    assert not feed(api)["live"]
    assert connect().status_code == 503
    client = Mock()
    monkeypatch.setattr(domain_db, "socket", MessageSocket("1234567890", "ap-southeast-1", client))
    start = feed(api)
    assert start["live"] and not start["publicKey"]
    grant = connect()
    assert grant.status_code == 200, grant.text
    assert "no-store" in grant.headers.get("cache-control", "")
    ticket = client.put_item.call_args.kwargs["Item"]
    assert grant.json()["ticket"] not in str(ticket)
    assert ticket["pk"]["S"].startswith("ticket#")
    client.reset_mock()
    with pytest.raises(ValueError), domain_db.transaction() as session:
        problem(session, graph["owner_id"])
        raise ValueError()
    with domain_db.transaction() as session:
        with pytest.raises(ValueError), session.begin_nested():
            problem(session, graph["owner_id"])
            raise ValueError()
    client.put_item.assert_not_called()
    with domain_db.transaction() as session:
        problem(session, graph["owner_id"])
        problem(session, graph["owner_id"])
        client.put_item.assert_not_called()
    client.put_item.assert_called_once()
    wake = client.put_item.call_args.kwargs["Item"]
    assert wake["pk"]["S"].startswith("wake#")
    assert wake["channels"] == {"SS": [ticket["channel"]["S"]]}
    assert set(wake) == {"pk", "sk", "expires", "channels"}
    # A quiet edit refreshes the session without creating an inbox item.
    with domain_db.transaction() as session:
        session.add(
            SessionEvent(
                session_id=graph["session_id"],
                session_version=1,
                actor_id=graph["owner_id"],
                actor_name="Owner",
                kind="session_summary",
            )
        )
        client.put_item.assert_called_once()
    assert client.put_item.call_count == 2
    refresh = client.put_item.call_args.kwargs["Item"]
    assert set(refresh) == set(wake) and refresh["channels"] == wake["channels"]
    client.put_item.side_effect = RuntimeError("synthetic")
    with domain_db.transaction() as session:
        package_notice(
            session,
            select(StaffUser.id).where(StaffUser.id == graph["owner_id"]),
            actor_id=graph["owner_id"],
            actor_name="Owner",
            kind="package",
            title="Notice",
            body="Test",
        )
    assert client.put_item.call_count == 3
    assert len(feed(api, start["cursor"])["messages"]) == 2  # Only the email problems


def test_socket_handshake_replay_expiry_and_delivery(monkeypatch):
    import time

    from app.message_socket import MessageSocket
    from infrastructure.message_socket_handler import route, wake
    from infrastructure.message_socket_stack import template

    table = Mock()
    api = MessageSocket("1234567890", "ap-southeast-1", table)
    now = int(time.time())
    token = api.issue(uuid4())
    item = table.put_item.call_args.kwargs["Item"]
    table.delete_item.side_effect = [{"Attributes": item}, {}, {"Attributes": item}]
    origin = "https://staff.example"
    monkeypatch.setenv("PORTAL_ORIGIN", origin)
    monkeypatch.setenv("API_ID", "1234567890")
    context = {
        "apiId": "1234567890",
        "stage": "live",
        "routeKey": "$connect",
        "connectionId": "abc",
    }
    headers = {
        "Origin": "https://wrong.example",
        "Sec-WebSocket-Protocol": "fitfinity-v1, ticket." + token,
    }
    event = {"headers": headers, "requestContext": context}
    assert route(event, table, now)["statusCode"] == 403
    table.delete_item.assert_not_called()
    headers["Origin"] = origin
    assert route(event, table, now) == {
        "statusCode": 200,
        "headers": {"Sec-WebSocket-Protocol": "fitfinity-v1"},
    }
    assert table.delete_item.call_args.kwargs["Key"]["pk"] == item["pk"]
    assert route(event, table, now)["statusCode"] == 403
    assert route(event, table, now + 31)["statusCode"] == 403
    connection = table.put_item.call_args.kwargs["Item"]
    assert connection["pk"]["S"] == "session#" + item["channel"]["S"]
    table.query.return_value = {"Items": [connection]}
    gateway = Mock()
    signal = {
        "pk": {"S": "wake#1"},
        "expires": {"N": str(now + 60)},
        "channels": {"SS": [item["channel"]["S"]]},
    }
    record = {"eventName": "INSERT", "dynamodb": {"NewImage": signal}}
    wake([record, record], table, gateway, now)
    wake([record], table, gateway, now + 61)
    gateway.post_to_connection.assert_called_once_with(ConnectionId="abc", Data=b"messages")
    context["routeKey"] = "$disconnect"
    table.delete_item.side_effect = [
        {"Attributes": table.put_item.call_args_list[-2].kwargs["Item"]},
        {},
    ]
    assert route(event, table, now)["statusCode"] == 200
    assert table.delete_item.call_args.kwargs["Key"]["pk"] == connection["pk"]
    resources = template()["Resources"]
    assert resources["Socket"]["Properties"]["ProtocolType"] == "WEBSOCKET"
    assert "VpcConfig" not in resources["Handler"]["Properties"]
    assert resources["Connections"]["Properties"]["BillingMode"] == "PAY_PER_REQUEST"
    assert resources["Events"]["Properties"]["MaximumRetryAttempts"] == 2
    assert (
        resources["Publisher"]["Properties"]["PolicyDocument"]["Statement"][0]["Action"]
        == "dynamodb:PutItem"
    )


@pytest.mark.database
@pytest.mark.parametrize("graph", ["future"], indirect=True)
@pytest.mark.parametrize("with_package", [False, True])
def test_owner_gets_one_private_alert_for_trainer_created_client(
    api, domain_db, graph, receiver, with_package
):
    from app.api.client_creation import CreateClient, create
    from app.models.people import Trainer
    from tests.test_client_creation import body
    from tests.test_client_matching import declared_hours

    sent, _, device = receiver
    enable(domain_db, {"client_created": {"owner": True}})
    subscribe(api, device)
    declared_hours(domain_db, graph)
    with domain_db.transaction() as session:
        trainer = session.get(Trainer, graph["trainer_id"])
        trainer.can_add_client = True
        trainer.can_manage_packages = with_package
    actor = Principal(graph["user_id"], "Trainer One", "trainer", graph["trainer_id"])
    payload = body(graph)
    payload["people"][0].update(healthNotes="", assessments=[])
    payload["trainerVersion"] = 2
    if not with_package:
        payload = {key: payload[key] for key in ("people", "type", "remarks")}
    key = uuid4()
    cursor = feed(api)["cursor"]
    for _ in range(2):
        with domain_db.transaction() as session:
            created = create(session, actor, key, CreateClient.model_validate(payload))
    assert len(sent) == 1
    assert sent[0]["title"] == "New client"
    assert sent[0]["body"] == "A trainer added a client. Open OneFitfinity to review."
    assert feed(api, cursor)["messages"] == [sent[0]["id"]]
    with domain_db.transaction() as session:
        message = session.get(Message, sent[0]["id"])
        assert message.client_id == created.id and message.kind == "client_created"
        assert ("Package pending" in message.body) is not with_package


def add_cover(session, name):
    from app.models.people import StaffUser, Trainer

    account = StaffUser(name=name, email=f"{name.lower()}@example.test", role="trainer")
    session.add(account)
    session.flush()
    trainer = Trainer(
        user_id=account.id,
        name=name,
        email=account.email,
        phone_country_code="+65",
        phone_number="91234567",
        gender="Other",
        trainer_type="Strength",
        peak_rate_cents=8000,
        off_peak_rate_cents=5500,
        approve_session_trainer=False,
    )
    session.add(trainer)
    session.flush()
    return Principal.from_staff(account, trainer.id)


@pytest.mark.database
@pytest.mark.parametrize("watcher", ["main", "cover"])
def test_package_trainer_push_after_onward_cover(
    api, domain_db, graph, receiver, auth_settings, auth_service, fake_cognito, watcher
):
    """A hands to B, then B hands to C. No late delivery to B after the second save."""
    import time

    from app.api import session_changes
    from app.models.people import Trainer
    from tests.test_staff_api import trainer_login

    identity = graph["session_id"]
    sent, _, device = receiver
    main = Principal(graph["user_id"], "Trainer One", "trainer", graph["trainer_id"])
    with domain_db.transaction() as session:
        session.get(Trainer, main.trainer_id).approve_session_trainer = False
        cover = add_cover(session, "Cover")
        final = add_cover(session, "Final")
    viewer = main if watcher == "main" else cover
    trainer_login(
        api, domain_db, {"user_id": viewer.user_id}, auth_settings, auth_service, fake_cognito
    )
    enable(domain_db, {"assigned": {"trainer": True}, "removed": {"trainer": True}})
    subscribe(api, device)

    def reassign(actor, recipient):
        with domain_db.transaction() as session:
            review = session_changes.review(session, actor, identity, "trainer")
            body = session_changes.ChangeTrainer(
                expected=review.expected, trainerId=recipient.trainer_id
            )
        key_id = uuid4()
        for _ in range(2):
            with domain_db.transaction() as session:
                session_changes.save(session, actor, identity, key_id, "trainer", body)

    reassign(main, cover)
    if watcher == "main":
        assert not sent
    else:
        assert [row["title"] for row in sent] == ["New session assigned"]
        with domain_db.transaction() as session:
            stage(session, session.get(Message, sent[0]["id"]), "assigned")
            delayed = capture(session, domain_db.push_hours)
            assert len(delayed) == 1
    cursor = feed(api)["cursor"]
    reassign(cover, final)
    if watcher == "main":
        assert [row["title"] for row in sent] == ["Session reassigned"]
        assert sent[0]["body"] == "Open OneFitfinity to view the new Trainer."
        assert feed(api, cursor)["messages"] == [sent[0]["id"]]
        with domain_db.transaction() as session:
            notice = session.get(Message, sent[0]["id"])
            assert notice.kind == "session_transfer" and notice.trainer_id == final.trainer_id
            assert "Cover → Final" in notice.body
    else:
        dispatch(domain_db, delayed, time.monotonic() + 5)
        assert len(sent) == 1
        [removed] = api.get("/api/messages").json()
        assert removed["kind"] == "session_reassigned"
        assert not removed.get("sessionId") and not removed.get("clientId")


@pytest.mark.database
@pytest.mark.parametrize("role", ["owner", "admin", "trainer"])
@pytest.mark.parametrize("attended", [True, False])
def test_attendance_notifies_management_once(
    api,
    domain_db,
    graph,
    receiver,
    invitations,
    auth_service,
    auth_settings,
    fake_cognito,
    role,
    attended,
):
    from app.api import session_acknowledgements as attendance
    from tests.test_session_acknowledgements_api import STROKES, signed_review

    identity = graph["session_id"]
    actor = Principal(graph["user_id"], "Trainer One", "trainer", graph["trainer_id"])
    if role == "trainer":
        from app.models.training import TrainingSession
        from tests.test_staff_api import trainer_login

        with domain_db.transaction() as session:
            actor = add_cover(session, "Cover")
            session.get(TrainingSession, identity).trainer_id = actor.trainer_id
    viewed = signed_review(api, domain_db, identity, attended=attended)
    if role == "trainer":
        trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    if role == "admin":
        admin = create_admin(api).json()["id"]
        login_admin(api, auth_service, auth_settings, fake_cognito, admin)
    sent, _, device = receiver
    steps = (
        [("session_completed", "Session completed")]
        if attended
        else [
            ("session_no_show", "Late / No-show"),
            ("session_corrected", "Attendance corrected"),
        ]
    )
    enable(domain_db, {event: {role: True} for event, _ in steps})
    subscribe(api, device)
    for index, (event, title) in enumerate(steps):
        cursor = feed(api)["cursor"]
        key_id = uuid4()
        if index:
            if role == "trainer":
                # After no-show the cover has lost profile access. Management corrects it.
                actor = Principal(graph["owner_id"], "Owner Original", "owner", None)
            with domain_db.transaction() as session:
                viewed = attendance.review(session, actor, identity).model_dump()
        signed = {"method": "signature", "signerName": "Client", "signature": STROKES}
        details = signed if attended or index else {"method": "late_no_show"}
        body = attendance.SaveAcknowledgement(expected=viewed["expected"], **details)
        for _ in range(2):
            with domain_db.transaction() as session:
                attendance.save(session, actor, identity, key_id, body)
        assert len(sent) == index + 1
        assert sent[index]["title"] == title
        incoming = feed(api, cursor)["messages"]
        assert incoming.count(sent[index]["id"]) == 1
        with domain_db.transaction() as session:
            # The two-session fixture also reaches renewal on its first debit.
            kinds = sorted(session.get(Message, item).kind for item in incoming)
            assert kinds == ([event] if index else ["renewal", event])
            notice = session.get(Message, sent[index]["id"])
            assert notice.session_id == identity and notice.kind == event
            assert notice.title.startswith(title + " · ")
            assert "Session · 1" in notice.body.splitlines()
            assert notice.actor_id == actor.user_id
            if role == "trainer":
                assert notice.trainer_id != graph["trainer_id"]
                assert "Trainer · Cover" in notice.body
            assert session.scalar(select(Message).where(scope(actor), Message.id == notice.id))
            other = Principal(uuid4(), "Unassigned", "trainer", uuid4())
            assert not session.scalar(select(Message).where(scope(other), Message.id == notice.id))


def check_admin_delivery(database, identity, receiver):
    """Check the same admin device before and after its authority changes."""
    import time
    from uuid import UUID

    from app.models.admin_management import AdminApprovalRequirement
    from app.models.people import StaffUser

    uid = UUID(identity)
    events = {
        "client_created",
        "package_added",
        "availability_changed",
        "trainer_permissions",
        "permissions",
    }
    enable(database, {event: {"admin": True} for event in events})
    with database.transaction() as session:
        owner = session.scalar(select(StaffUser).where(StaffUser.role == "owner"))
        admin = session.get(StaffUser, uid)
        admin.manage_trainer_grants = True
        for kind, keys in (
            ("trainer_permissions", ["trainer_permissions", "permissions"]),
            ("client_created", ["client_created"]),
            ("package_added", ["package_added"]),
            ("availability_update", ["availability_changed"]),
            ("authenticator_reset", []),
            ("admin_account", []),
            ("automatic_email_problem", []),
        ):
            notice = Message(
                kind=kind, title="Test", body="Test", actor_id=owner.id, actor_name=owner.name
            )
            session.add(notice)
            session.flush()
            session.add(MessageReceipt(message_id=notice.id, user_id=owner.id))
            for event in keys:
                stage(session, notice, event)
        batch = capture(session, database.push_hours)
        assert {t.event for t in batch} == events - {"permissions"}
        assert len(batch) == 4
        affected = {
            target.message
            for target in batch
            if target.event.startswith(("availability", "trainer"))
        }
        assert len(affected) == 2
        for mid in affected:
            session.add(MessageReceipt(message_id=mid, user_id=uid))
        session.flush()

        def visible():
            return set(
                session.scalars(select(Message.kind).where(scope(Principal.from_staff(admin))))
            )

        assert {
            "availability_update",
            "trainer_permissions",
            "client_created",
            "package_added",
        } <= visible()
        # A direct read receipt must never override a revoked management grant.
        admin.manage_trainer_grants = False
        session.add(AdminApprovalRequirement(user_id=uid, area="sessionContent", required=True))
        session.flush()
        assert not visible().intersection(
            {
                "trainer_permissions",
                "availability_update",
                "authenticator_reset",
                "automatic_email_problem",
            }
        )
        assert "client_created" in visible()
    dispatch(
        database, {t: s for t, s in batch.items() if t.message in affected}, time.monotonic() + 5
    )
    assert not receiver[0] and not receiver[1].request.called
