"""Historic session content remains visible but never offers a write or media recovery."""

from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.models.communications import Message, MessageReceipt
from app.models.session_mutations import SessionMutation, SessionMutationUndo
from tests.test_session_undo_api import undo
from tests.test_staff_api import api as api

pytestmark = pytest.mark.database


@pytest.mark.parametrize(
    "operation", ["session.recording", "session.outcome", "session.summary", "session.handoff"]
)
def test_historical_content_has_no_undo_even_inside_deadline(api, graph, domain_db, operation):
    identity, message_id = uuid4(), uuid4()
    actor = dict(actor_id=graph["owner_id"], actor_name="Owner Original")
    with domain_db.transaction() as session:
        session.add(
            Message(
                id=message_id,
                kind="session_update",
                title="Previous session change",
                body="Previous activity",
                client_id=graph["client_id"],
                **actor,
            )
        )
        session.flush()
        session.add(MessageReceipt(message_id=message_id, user_id=graph["owner_id"]))
        session.add(
            SessionMutation(
                id=identity,
                operation=operation,
                request_key=uuid4(),
                actor_role="owner",
                message_id=message_id,
                **actor,
                expires_at=session.scalar(select(func.clock_timestamp())) + timedelta(hours=24),
            )
        )

    inbox = api.get("/api/messages").json()
    assert not next(item for item in inbox if item["id"] == str(message_id)).get("undo")
    assert api.get(f"/api/session-changes/{identity}/undo-review").status_code == 404
    assert undo(api, identity, {"expected": "0" * 64}).status_code == 404
    with domain_db.transaction() as session:
        assert session.scalar(select(func.count()).select_from(SessionMutationUndo)) == 0
