"""Client profile editors follow effective access across Singapore purchase start dates."""

from datetime import date
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.api.portal_directory_models import subject_scope
from app.authorization import Principal

BEFORE = date(2026, 10, 13)
START = date(2026, 10, 14)


def purchase(trainer_id, start):
    return SimpleNamespace(
        id=uuid4(),
        trainer_id=trainer_id,
        status="active",
        stage="current" if start == BEFORE else "queued",
        start_date=start,
        used=0,
        total_sessions=12,
        has_unfinished_cover=False,
    )


def scope(actor, record, day, *, coaching, can_add_client=True):
    trainer = SimpleNamespace(id=actor.trainer_id, status="active", can_add_client=can_add_client)
    value = SimpleNamespace(clients=[record], trainers=[trainer], businessDate=day)
    return subject_scope(None, actor, "clients", value, coaching=coaching)


@pytest.mark.parametrize("role", ["owner", "admin", "trainer"])
def test_purchase_start_keeps_the_same_authority_for_an_unaffected_editor(role):
    trainer_id = uuid4()
    actor = Principal(uuid4(), "Viewer", role, trainer_id if role == "trainer" else None)
    client = SimpleNamespace(
        id=uuid4(),
        status="active",
        intake_pending=False,
        purchases=[purchase(trainer_id, BEFORE), purchase(uuid4(), START)],
    )
    before = scope(actor, client, BEFORE, coaching=True)
    assert before.personalWrite and not before.temporaryCover
    assert scope(actor, client, START, coaching=True) == before


@pytest.mark.parametrize("cover", [False, True])
def test_trainer_access_changes_on_first_own_start_and_last_credit(cover):
    actor = Principal(uuid4(), "Trainer", "trainer", uuid4())
    own = purchase(actor.trainer_id, START)
    client = SimpleNamespace(
        id=uuid4(),
        status="active",
        intake_pending=False,
        purchases=[purchase(uuid4(), BEFORE), own],
    )
    before = scope(actor, client, BEFORE, coaching=cover)
    assert before.temporaryCover is cover and before.coachingNotes is cover
    started = scope(actor, client, START, coaching=True)
    assert started.personalWrite and started.coachingNotes and not started.temporaryCover
    assert started.authority != before.authority

    revoked = scope(actor, client, START, coaching=True, can_add_client=False)
    assert not revoked.personalWrite and revoked.authority != started.authority
    own.used = own.total_sessions
    ended = scope(actor, client, START, coaching=cover)
    assert not ended.personalWrite
    assert ended.coachingNotes is cover and ended.temporaryCover is cover
    assert ended.authority != started.authority
