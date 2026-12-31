"""Package commands preserve history and unrelated purchases in isolated PostgreSQL."""

from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import DBAPIError

from app.auth.errors import AuthError
from app.models.admin_management import AdminApprovalRequirement
from app.models.communications import Message, MessageReceipt
from app.models.package_actions import PackageActionReceipt, SessionArchive
from app.models.people import Trainer
from app.models.session_attribution import SessionTrainerAttribution
from app.models.training import (
    ExercisePlanItem,
    PackagePurchase,
    TrainingSession,
)
from tests.domain_fixtures import future_purchase
from tests.request_budget import request_budget
from tests.test_admin_api import create_admin, login_admin
from tests.test_admin_api import invitations as invitations
from tests.test_request_resolution import replacement as replacement
from tests.test_staff_api import api as api
from tests.test_staff_api import trainer_login

pytestmark = pytest.mark.database
future = future_purchase


def review(api, graph, purchase_id, operation="deactivate"):
    response = api.get(
        f"/api/clients/{graph['client_id']}/purchases/{purchase_id}/action-review",
        params={"operation": operation},
    )
    assert response.status_code == 200, response.text
    return response.json()


def save(api, graph, viewed, *, delete=False, key=None):
    return api.post(
        f"/api/clients/{graph['client_id']}/purchases/{viewed['purchaseId']}/actions",
        json={
            "operation": viewed["operation"],
            "expected": viewed["expected"],
            "deleteUpcomingSessions": delete,
        },
        headers={"Idempotency-Key": str(key or uuid4())},
    )


@pytest.mark.parametrize("delete", [False, True])
def test_deactivation_preserves_history_other_purchase_and_original_receipt(
    api, domain_db, graph, future, delete
):
    identity, bookings = future
    viewed = review(api, graph, identity)
    assert {row["id"] for row in viewed["eligible"]} == {str(x) for x in bookings}
    key = uuid4()
    response = save(api, graph, viewed, delete=delete, key=key)
    assert response.status_code == 200, response.text
    assert bool(response.json()["undoUntil"]) is delete
    assert save(api, graph, viewed, delete=delete, key=key).json() == response.json()
    assert api.get(f"/api/package-actions/{key}").json() == response.json()
    assert save(api, graph, viewed, delete=not delete, key=key).status_code == 409
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, identity).status == "inactive"
        assert session.get(PackagePurchase, graph["purchase_id"]).status == "active"
        assert session.get(TrainingSession, graph["session_id"]) is not None
        assert (
            session.scalar(
                select(ExercisePlanItem).where(ExercisePlanItem.session_id == bookings[0])
            ).name
            == "Retain squat"
        )
        assert (session.get(TrainingSession, bookings[0]) is None) == delete
        assert len(session.scalars(select(SessionArchive)).all()) == (2 if delete else 0)


def test_separate_deletion_requires_inactive_purchase_and_retains_undo_receipt(
    api, domain_db, graph, future
):
    identity, bookings = future
    path = f"/api/clients/{graph['client_id']}/purchases/{identity}/action-review"
    assert api.get(path, params={"operation": "delete_sessions"}).status_code == 409
    assert save(api, graph, review(api, graph, identity)).status_code == 200
    viewed = review(api, graph, identity, "delete_sessions")
    response = save(api, graph, viewed)
    assert response.status_code == 200, response.text
    assert response.json()["undoUntil"]
    assert set(response.json()["deletedSessionIds"]) == {str(x) for x in bookings}
    assert response.json()["status"] == "inactive"
    with domain_db.transaction() as session:
        assert len(session.scalars(select(SessionArchive)).all()) == 2
        assert len(session.scalars(select(PackageActionReceipt)).all()) == 2


def test_stale_review_is_rejected_without_partial_archive(api, domain_db, graph, future):
    identity, bookings = future
    viewed = review(api, graph, identity)
    with domain_db.transaction() as session:
        session.get(TrainingSession, bookings[0]).trainer_comments = "Changed after review"
    response = save(api, graph, viewed, delete=True)
    assert response.status_code == 409, response.text
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, identity).status == "active"
        assert session.scalars(select(SessionArchive)).all() == []


def test_interrupted_delete_rolls_back_lifecycle_archives_and_notice(api, domain_db, graph, future):
    identity, bookings = future
    viewed = review(api, graph, identity)

    def fail(_conn, _cursor, sql, _args, _context, many):
        if sql.startswith("DELETE FROM training_sessions"):
            assert not many
            raise AuthError("invalid_request", "Synthetic interrupted deletion", 422)

    event.listen(domain_db.engine, "after_cursor_execute", fail)
    try:
        response = save(api, graph, viewed, delete=True)
        assert response.status_code == 422, response.text
    finally:
        event.remove(domain_db.engine, "after_cursor_execute", fail)
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, identity).status == "active"
        assert all(session.get(TrainingSession, x) is not None for x in bookings)
        assert session.scalars(select(SessionArchive)).all() == []
        assert session.scalars(select(PackageActionReceipt)).all() == []
        assert session.scalars(select(Message)).all() == []
        assert session.scalars(select(MessageReceipt)).all() == []


def test_partial_version_match_rolls_back_the_whole_delete(
    api, graph, domain_db, future, monkeypatch
):
    from types import SimpleNamespace

    from app.api import package_action_save

    identity, bookings = future
    viewed = review(api, graph, identity)
    delete = package_action_save.delete_archived

    def stale(session, rows):
        first, *others = rows
        assert others
        delete(session, [SimpleNamespace(id=first.id, version=first.version + 1), *others])

    monkeypatch.setattr(package_action_save, "delete_archived", stale)
    assert save(api, graph, viewed, delete=True).status_code == 409
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, identity).status == "active"
        assert all(session.get(TrainingSession, x) is not None for x in bookings)
        assert session.scalars(select(SessionArchive)).all() == []
        assert session.scalars(select(PackageActionReceipt)).all() == []
        assert session.scalars(select(Message)).all() == []


def test_trainer_cannot_review_save_or_read_owner_receipt(
    api, domain_db, graph, future, auth_settings, auth_service, fake_cognito
):
    identity, _ = future
    viewed = review(api, graph, identity)
    key = uuid4()
    assert save(api, graph, viewed, key=key).status_code == 200
    deletion = save(api, graph, review(api, graph, identity, "delete_sessions")).json()
    action = f"/api/package-actions/{deletion['id']}"
    expected = api.get(action + "/undo-review").json()["expected"]
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)
    path = f"/api/clients/{graph['client_id']}/purchases/{identity}/action-review"
    assert api.get(path, params={"operation": "deactivate"}).status_code == 403
    assert save(api, graph, viewed).status_code == 403
    assert api.get(f"/api/package-actions/{key}").status_code == 403
    assert api.get(action + "/undo-review").status_code == 403
    forbidden = api.post(
        action + "/undo",
        json={"expected": expected},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert forbidden.status_code == 403


def test_archived_history_cannot_be_deleted_without_command(api, domain_db, graph, future):
    _, bookings = future
    with pytest.raises(DBAPIError), domain_db.transaction() as session:
        session.delete(session.get(TrainingSession, bookings[0]))
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, bookings[0]) is not None


@pytest.mark.parametrize("future", [2, 12, 365], indirect=True)
def test_undo_restores_same_ids_increasing_versions_and_retained_plan(
    api, domain_db, graph, future, fake_cognito
):
    identity, bookings = future

    def booking_state(session):
        # Compare with the original database rows, independently of the archive field list.
        columns = [
            col
            for col in TrainingSession.__table__.columns
            if col.name not in {"version", "updated_at"}
        ]
        return session.execute(
            select(*columns)
            .where(TrainingSession.purchase_id == identity)
            .order_by(TrainingSession.id)
        ).all()

    with domain_db.transaction() as session:
        original = booking_state(session)
    view = review(api, graph, identity)
    with request_budget(domain_db, fake_cognito, reads=1, statements=13):
        assert save(api, graph, view).status_code == 200
    view = review(api, graph, identity, "delete_sessions")
    deletion_key = uuid4()
    with request_budget(domain_db, fake_cognito, reads=1, statements=16):
        deleted = save(api, graph, view, key=deletion_key).json()
    assert set(deleted["deletedSessionIds"]) == {str(x) for x in bookings}
    with request_budget(domain_db, fake_cognito, reads=1, statements=5):
        assert save(api, graph, view, key=deletion_key).json() == deleted
    path = f"/api/package-actions/{deleted['id']}"
    with request_budget(domain_db, fake_cognito, reads=1, statements=8):
        viewed = api.get(path + "/undo-review")
    assert viewed.status_code == 200, viewed.text
    key = uuid4()

    def restore():
        return api.post(
            path + "/undo",
            json={"expected": viewed.json()["expected"]},
            headers={"Idempotency-Key": str(key)},
        )

    with request_budget(domain_db, fake_cognito, reads=1, statements=14):
        response = restore()
    assert response.status_code == 200, response.text
    with request_budget(domain_db, fake_cognito, reads=1, statements=5):
        assert restore().json() == response.json()
    changed = api.post(
        path + "/undo",
        json={"expected": "0" * 64},
        headers={"Idempotency-Key": str(key)},
    )
    assert changed.status_code == 409
    assert changed.json()["error"]["code"] == "idempotency_conflict"
    assert api.get(f"/api/package-undos/{key}").json() == response.json()
    assert api.get(path + "/undo-review").status_code == 409
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, identity).status == "inactive"
        assert booking_state(session) == original
        notices = session.scalars(select(Message.id).where(Message.kind == "package_updated")).all()
        assert len(notices) == 3
        for notice in notices:
            receipts = session.scalars(
                select(MessageReceipt).where(MessageReceipt.message_id == notice)
            ).all()
            assert len(receipts) == 2
            assert {r.user_id for r in receipts} == {graph["owner_id"], graph["user_id"]}
            assert all(r.version == 1 for r in receipts)
            assert {r.user_id for r in receipts if r.read_at} == {graph["owner_id"]}
        restored_rows = session.execute(
            select(TrainingSession, SessionArchive, SessionTrainerAttribution)
            .join(SessionArchive, SessionArchive.session_id == TrainingSession.id)
            .join(
                SessionTrainerAttribution,
                SessionTrainerAttribution.session_id == TrainingSession.id,
            )
            .where(TrainingSession.purchase_id == identity)
        ).all()
        assert {row.id for row, _, _ in restored_rows} == set(bookings)
        for restored, archive, attribution in restored_rows:
            assert restored.version == archive.original_version + 1
            assert restored.session_number == archive.session_number
            assert restored.created_at == archive.original_created_at
            assert attribution.original_trainer_id == graph["trainer_id"]
            assert attribution.original_state == "captured"
        assert (
            session.scalar(
                select(ExercisePlanItem).where(ExercisePlanItem.session_id == bookings[0])
            ).name
            == "Retain squat"
        )


def test_archive_migration_round_trip_retains_empty_schema(migrate):
    migrate()
    migrate("downgrade", "20261024_0042")
    migrate()


def test_populated_archive_downgrade_refuses_without_removing_history(
    api, domain_db, graph, future, migrate
):
    identity, bookings = future
    assert save(api, graph, review(api, graph, identity), delete=True).status_code == 200
    with pytest.raises(DBAPIError, match="ck_package_action_receipts_undo_scope"):
        migrate("downgrade", "20261024_0042")
    with domain_db.transaction() as session:
        assert len(session.scalars(select(SessionArchive)).all()) == 2
        assert session.get(TrainingSession, bookings[0]) is None


@pytest.mark.parametrize("same_key", [True, False])
def test_concurrent_commands_use_distinct_connections_and_one_effect(
    api, domain_db, database_settings, graph, future, same_key
):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import text

    from app.api.package_action_save import save as persist
    from app.api.package_action_schemas import SavePackageAction
    from app.authorization import Principal
    from app.database import Database

    identity, _ = future
    viewed = review(api, graph, identity)
    command = SavePackageAction(
        expected=viewed["expected"], operation="deactivate", deleteUpcomingSessions=True
    )
    principal = Principal(graph["owner_id"], "Owner Original", "owner", None)
    gate, original = Barrier(2), uuid4()

    def run(index):
        independent = Database(database_settings)
        try:
            with independent.transaction() as session:
                pid = session.scalar(text("SELECT pg_backend_pid()"))
                gate.wait(timeout=4)
                result = persist(
                    session,
                    principal,
                    graph["client_id"],
                    identity,
                    original if same_key or index == 0 else uuid4(),
                    command,
                )
                return pid, result.model_dump(mode="json")
        except AuthError as error:
            return pid, error.status
        finally:
            independent.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(run, range(2)))
    assert len({pid for pid, _ in outcomes}) == 2
    values = [value for _, value in outcomes]
    if same_key:
        assert values[0] == values[1]
    else:
        assert sum(value == 409 for value in values) == 1
    with domain_db.transaction() as session:
        assert len(session.scalars(select(PackageActionReceipt)).all()) == 1
        assert len(session.scalars(select(SessionArchive)).all()) == 2


def test_foreign_purchase_pair_and_unrelated_receipt_are_unavailable(api, graph, future):
    identity, _ = future
    response = api.get(
        f"/api/clients/{uuid4()}/purchases/{identity}/action-review",
        params={"operation": "deactivate"},
    )
    assert response.status_code == 404
    assert api.get(f"/api/package-actions/{uuid4()}").status_code == 404


def test_expired_undo_leaves_archived_bookings_deleted(api, domain_db, graph, future, monkeypatch):

    from app.api import package_action_review

    identity, bookings = future
    assert save(api, graph, review(api, graph, identity)).status_code == 200
    deleted = save(api, graph, review(api, graph, identity, "delete_sessions")).json()
    future_clock = package_action_review.clock() + timedelta(hours=25)
    monkeypatch.setattr(package_action_review, "clock", lambda: future_clock)
    response = api.get(f"/api/package-actions/{deleted['id']}/undo-review")
    assert response.status_code == 409, response.text
    with domain_db.transaction() as session:
        assert all(session.get(TrainingSession, identity) is None for identity in bookings)


def test_deletion_rejects_pending_request_and_undo_projects_retained_reversal(
    api, domain_db, graph, future
):
    from app.models.communications import ChangeRequest, RequestEvent
    from tests.test_message_api import seed_request

    identity, bookings = future
    with domain_db.transaction() as session:
        booking = session.get(TrainingSession, bookings[0])
        proposal, _ = seed_request(
            session,
            {
                **graph,
                "purchase_id": identity,
                "session_id": booking.id,
                "start_date": booking.training_date,
            },
            "session_postpone",
        )
    assert save(api, graph, review(api, graph, identity)).status_code == 200
    deleted = save(api, graph, review(api, graph, identity, "delete_sessions"))
    assert deleted.status_code == 200, deleted.text
    with domain_db.transaction() as session:
        assert session.get(ChangeRequest, proposal).status == "rejected"
        assert [
            row.status
            for row in session.scalars(
                select(RequestEvent)
                .where(RequestEvent.request_id == proposal)
                .order_by(RequestEvent.sequence)
            )
        ] == ["pending", "rejected"]
    path = f"/api/package-actions/{deleted.json()['id']}"
    viewed = api.get(path + "/undo-review").json()
    saved = api.post(
        path + "/undo",
        json={"expected": viewed["expected"]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert saved.status_code == 200, saved.text
    notices = [row for row in api.get("/api/messages").json() if row["requestId"] == str(proposal)]
    assert notices and all(row["reversedAt"] for row in notices)
    with domain_db.transaction() as session:
        assert session.get(ChangeRequest, proposal).status == "rejected"
        assert (
            len(
                session.scalars(
                    select(RequestEvent).where(RequestEvent.request_id == proposal)
                ).all()
            )
            == 2
        )


def test_undo_rechecks_fixed_schedule_after_review(api, domain_db, graph, future):
    from tests.test_message_api import seed_request

    identity, bookings = future
    assert save(api, graph, review(api, graph, identity)).status_code == 200
    deleted = save(api, graph, review(api, graph, identity, "delete_sessions")).json()
    path = f"/api/package-actions/{deleted['id']}"
    expected = api.get(path + "/undo-review").json()["expected"]
    with domain_db.transaction() as session:
        seed_request(session, graph, "fixed_weekly_schedule")
    assert api.get(path + "/undo-review").status_code == 409
    assert (
        api.post(
            path + "/undo", json={"expected": expected}, headers={"Idempotency-Key": str(uuid4())}
        ).status_code
        == 409
    )
    with domain_db.transaction() as session:
        assert all(session.get(TrainingSession, booking) is None for booking in bookings)


def test_credited_booking_survives_package_action(api, domain_db, graph):
    from app.models.training import CreditDebit
    from app.persistence import acknowledge

    identity = graph["session_id"]
    with domain_db.transaction() as session:
        acknowledge(
            session,
            identity,
            session.get(TrainingSession, identity).version,
            graph["owner_id"],
            method="late_no_show",
        )
        session.flush()
        debit = session.scalar(select(CreditDebit.id).where(CreditDebit.session_id == identity))
    view = review(api, graph, graph["purchase_id"])
    result = save(api, graph, view, delete=True)
    assert result.status_code == 200, result.text
    assert str(identity) not in result.json()["deletedSessionIds"]
    with domain_db.transaction() as session:
        assert session.get(TrainingSession, identity).status == "completed"
        assert session.get(CreditDebit, debit).session_id == identity


def test_batched_rejections_keep_trainer_receipts_private(
    api, domain_db, graph, future, replacement
):
    from app.models.people import Trainer
    from tests.test_message_api import seed_request

    identity, bookings = future
    expected = {}
    with domain_db.transaction() as session:
        other = session.get(Trainer, replacement).user_id
        for booking, trainer, user in zip(
            bookings, [graph["trainer_id"], replacement], [graph["user_id"], other], strict=True
        ):
            row = session.get(TrainingSession, booking)
            if row.trainer_id != trainer:
                row.trainer_id = trainer
                row.version += 1
                session.flush()
            proposal, _ = seed_request(
                session,
                {
                    **graph,
                    "purchase_id": identity,
                    "session_id": booking,
                    "start_date": row.training_date,
                    "trainer_id": trainer,
                    "user_id": user,
                },
                "session_postpone",
            )
            expected[proposal] = {graph["owner_id"], user}
    response = save(api, graph, review(api, graph, identity), delete=True)
    assert response.status_code == 200, response.text
    with domain_db.transaction() as session:
        actual = {}
        for proposal, user in session.execute(
            select(Message.request_id, MessageReceipt.user_id)
            .join(MessageReceipt, MessageReceipt.message_id == Message.id)
            .where(Message.kind == "request_decision")
        ):
            actual.setdefault(proposal, set()).add(user)
        assert actual == expected


def test_trainer_package_grant_rechecked_before_deactivation_and_deletion(
    api, domain_db, graph, future, auth_settings, auth_service, fake_cognito
):
    identity, bookings = future
    trainer_login(api, domain_db, graph, auth_settings, auth_service, fake_cognito)

    def grant(enabled):
        with domain_db.transaction() as session:
            trainer = session.get(Trainer, graph["trainer_id"])
            trainer.can_add_client = not enabled
            trainer.can_manage_packages = enabled

    grant(True)
    viewed = review(api, graph, identity)
    grant(False)
    assert save(api, graph, viewed).status_code == 403
    grant(True)
    assert save(api, graph, viewed).status_code == 200
    deletion = review(api, graph, identity, "delete_sessions")
    assert {row["id"] for row in deletion["eligible"]} == {str(row) for row in bookings}
    assert save(api, graph, deletion).status_code == 200


def test_combined_deletion_has_one_message_and_restores_every_booking_and_status(
    api, domain_db, graph, future, invitations, auth_service, auth_settings, fake_cognito
):
    identity, bookings = future
    before = {row["id"] for row in api.get("/api/messages").json()}
    action = save(api, graph, review(api, graph, identity), delete=True).json()
    fresh = [row for row in api.get("/api/messages").json() if row["id"] not in before]
    assert len(fresh) == 1
    assert fresh[0]["undo"]["count"] == len(bookings)
    assert fresh[0]["undo"]["id"] == action["id"]
    path = f"/api/package-actions/{action['id']}"
    viewed = api.get(path + "/undo-review")
    assert viewed.status_code == 200, viewed.text
    key = uuid4()

    def restore():
        return api.post(
            path + "/undo",
            json={"expected": viewed.json()["expected"]},
            headers={"Idempotency-Key": str(key)},
        )

    # The shared Message stays readable. Authority to restore it can change.
    admin_id = create_admin(api).json()["id"]
    login_admin(api, auth_service, auth_settings, fake_cognito, admin_id)

    def package_access(allowed):
        with domain_db.transaction() as session:
            session.merge(
                AdminApprovalRequirement(
                    user_id=UUID(admin_id), area="clientPackages", required=not allowed
                )
            )

    def shared_message():
        return next(row for row in api.get("/api/messages").json() if row["id"] == fresh[0]["id"])

    package_access(False)
    assert not shared_message().get("undo")
    assert api.get(path + "/undo-review").status_code == 403
    assert restore().status_code == 403
    package_access(True)
    assert shared_message()["undo"]["id"] == action["id"]
    assert api.get(path + "/undo-review").status_code == 200
    result = restore()
    assert result.status_code == 200, result.text
    assert restore().json() == result.json()
    assert api.get(path + "/undo-review").status_code == 409
    with domain_db.transaction() as session:
        assert session.get(PackagePurchase, identity).status == "active"
        assert {
            row.id
            for row in session.scalars(
                select(TrainingSession).where(TrainingSession.purchase_id == identity)
            )
        } == set(bookings)
        assert session.get(PackagePurchase, graph["purchase_id"]).status == "active"


def test_deferred_session_keeps_attribution_through_package_delete_and_undo(
    api, domain_db, graph, future
):
    from tests.test_trainer_deactivation import read as read_deactivation
    from tests.test_trainer_deactivation import save as deactivate

    purchase, bookings = future
    batch = read_deactivation(api, graph)
    choices = {row["id"]: None for row in batch["sessions"]}
    assert set(map(str, bookings)).issubset(choices)
    result = deactivate(api, graph, {"expected": batch["expected"], "replacements": choices})
    assert result.status_code == 200, result.text
    action = save(api, graph, review(api, graph, purchase), delete=True)
    assert action.status_code == 200, action.text
    path = f"/api/package-actions/{action.json()['id']}"
    reviewed = api.get(path + "/undo-review")
    assert reviewed.status_code == 200, reviewed.text
    restored = api.post(
        path + "/undo",
        json={"expected": reviewed.json()["expected"]},
        headers={"Idempotency-Key": str(uuid4())},
    )
    assert restored.status_code == 200, restored.text
    with domain_db.transaction() as session:
        for identity in bookings:
            assert session.get(TrainingSession, identity).trainer_id is None
            original = session.get(SessionTrainerAttribution, identity)
            assert original.original_trainer_id == graph["trainer_id"]
            assert original.performed_by_trainer_id is None
