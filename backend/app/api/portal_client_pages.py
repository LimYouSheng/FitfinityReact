"""Build both session tabs for clients selected by the current authorized directory page."""

from math import ceil

from sqlalchemy import case, func, select

from app.api.portal_session_page import SessionPage, historical_session, latest_no_show
from app.api.portal_snapshot import PAGE_SIZE
from app.api.session_reads import calendar
from app.authorization import client_view_scope, package_session_scope, session_scope, unavailable
from app.models.people import Client
from app.models.training import TrainingSession


def first_pages(session, principal, identity, client_ids, today):
    if not client_ids:
        return {}
    booking = TrainingSession
    visible = select(Client.id).where(Client.id.in_(client_ids), client_view_scope(principal))
    historical = historical_session(today)
    # Open slots sort first in both periods. A single ranked statement retains independent
    # counts, deterministic ties and the first ten rows of each client and period.
    partition = (booking.client_id, historical)
    ordering = (
        case((booking.schedule_state == "open", 0), else_=1),
        case((historical, booking.training_date)).desc(),
        case((historical, booking.starts_at)).desc(),
        booking.training_date,
        booking.starts_at,
        booking.id,
    )
    query = select(
        booking.client_id,
        booking.id,
        historical.label("history"),
        func.count().over(partition_by=partition).label("total"),
        func.row_number().over(partition_by=partition, order_by=ordering).label("position"),
    ).where(booking.client_id.in_(visible), session_scope(principal))
    if principal.role == "trainer":
        query = query.where(
            (booking.trainer_id == principal.trainer_id) | package_session_scope(principal)
        )
    ranked = query.subquery()
    ids = {(key, period): [] for key in client_ids for period in ("history", "upcoming")}
    totals = {}
    missed = set()
    for row in session.execute(
        select(ranked, latest_no_show(ranked.c.id).label("missed"))
        .where(ranked.c.position <= PAGE_SIZE)
        .order_by(ranked.c.position)
    ):
        key = row.client_id, "history" if row.history else "upcoming"
        if row.history and row.missed:
            missed.add(row.id)
        ids[key].append(row.id)
        totals[key] = row.total
    selected = [item for group in ids.values() for item in group]
    all_rows = calendar(session, principal, ids=selected)
    by_id = {item.id: item for item in all_rows.sessions}
    if set(by_id) != set(selected):
        raise unavailable()
    labels = {
        field: {record.id: record for record in getattr(all_rows, field)}
        for field in ("clients", "trainers", "purchases")
    }
    pages = {key: [] for key in client_ids}
    for key, group in ids.items():
        client, period = key
        rows = [by_id[item] for item in group]
        value = {"sessions": rows}
        for field, attribute in (
            ("clients", "clientId"),
            ("trainers", "trainerId"),
            ("purchases", "purchaseId"),
        ):
            keys = dict.fromkeys(getattr(row, attribute) for row in rows)
            value[field] = [labels[field][item] for item in keys if item is not None]
        total = totals.get(key, 0)
        pages[client].append(
            SessionPage(
                identity=identity,
                client=client,
                page=1,
                pageCount=max(1, ceil(total / PAGE_SIZE)),
                total=total,
                query="",
                period=period,
                status="",
                start=None,
                end=None,
                businessDate=today,
                value=all_rows.model_copy(update=value),
                lateNoShowIds=[item for item in group if item in missed],
            )
        )
    return pages
