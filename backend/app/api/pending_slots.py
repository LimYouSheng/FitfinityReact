"""Load each pending proposal with its own old and new schedule rows."""

from itertools import groupby

from sqlalchemy import select

from app.models.communications import ChangeRequest, RequestSlot


def pending_slots(session, *filters, lock=False):
    query = (
        select(ChangeRequest.id, RequestSlot)
        .outerjoin(RequestSlot, RequestSlot.request_id == ChangeRequest.id)
        .where(ChangeRequest.status == "pending", *filters)
        .order_by(ChangeRequest.id)
    )
    if lock:
        query = query.with_for_update(of=ChangeRequest)
    for identity, rows in groupby(session.execute(query), key=lambda row: row[0]):
        yield identity, [slot for _, slot in rows if slot is not None]
