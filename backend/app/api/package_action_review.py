"""Bind a package action to its complete current records and exact eligible bookings."""

import hashlib
import json
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import aliased

from app.api.directory import bounded
from app.api.package_action_schemas import PackageActionReview
from app.api.session_booking_review import position
from app.authorization import conflict, require_package_management, unavailable
from app.models.communications import ChangeRequest
from app.models.people import Client
from app.models.training import Acknowledgement, CreditDebit, PackagePurchase, TrainingSession


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode()
    ).hexdigest()


def clock():
    return datetime.now(UTC)


def target(session, client_id, purchase_id):
    """Lock client, purchase and bookings in the shared domain order."""
    # Lock the client before the matching purchase. Read bookings in a fresh
    # statement after both locks so a concurrent writer's new rows are visible.
    owner = select(Client).where(Client.id == client_id).with_for_update().cte("locked_client")
    pair = session.execute(
        select(aliased(Client, owner), PackagePurchase)
        .select_from(PackagePurchase)
        .join(owner, PackagePurchase.client_id == owner.c.id)
        .where(PackagePurchase.id == purchase_id)
        .with_for_update(of=PackagePurchase)
    ).one_or_none()
    if pair is None:
        raise unavailable()
    client, purchase = pair
    rows = bounded(
        session,
        select(TrainingSession)
        .where(TrainingSession.purchase_id == purchase_id)
        .order_by(TrainingSession.id)
        .with_for_update(),
    )
    return client, purchase, rows


def review(session, principal, client_id, purchase_id, operation):
    """Eligibility is recomputed at save; a booking starting during review changes the hash."""
    require_package_management(session, principal)
    return review_locked(
        session, *authorized_target(session, principal, client_id, purchase_id), operation
    )


def authorized_target(session, principal, client_id, purchase_id):
    client, purchase, rows = target(session, client_id, purchase_id)
    require_purchase_scope(principal, client, purchase, rows)
    return client, purchase, rows


def require_purchase_scope(principal, client, purchase, rows):
    """A package grant never covers someone else's purchase or remaining bookings."""
    if not principal.manages_operations and (
        client.status != "active"
        or purchase.trainer_id != principal.trainer_id
        or any(
            row.trainer_id != principal.trainer_id
            for row in rows
            if row.status not in {"completed", "cancelled"}
        )
    ):
        raise unavailable()


def review_locked(session, client, purchase, rows, operation):
    """Read protected IDs and the database's canonical content hashes after locking."""
    if operation == "deactivate" and client.status != "active":
        raise conflict()
    if operation == "delete_sessions" and purchase.status != "inactive":
        raise conflict()
    ids = [row.id for row in rows]
    contents = {}
    protected = set()
    if ids:
        evidence = select(
            TrainingSession.id,
            func.ff_session_contents(TrainingSession.id),
            select(Acknowledgement.session_id)
            .where(Acknowledgement.session_id == TrainingSession.id)
            .exists()
            | select(CreditDebit.session_id)
            .where(CreditDebit.session_id == TrainingSession.id)
            .exists(),
        ).where(TrainingSession.purchase_id == purchase.id)
        for identity, fingerprint, final in session.execute(evidence):
            contents[identity] = fingerprint
            if final:
                protected.add(identity)
    now = clock().astimezone(ZoneInfo("Asia/Singapore")).replace(tzinfo=None)
    eligible = [
        row
        for row in rows
        if row.status not in {"completed", "cancelled"}
        and row.id not in protected
        and (
            row.schedule_state == "open" or datetime.combine(row.training_date, row.starts_at) > now
        )
    ]
    requests = bounded(
        session,
        select(ChangeRequest)
        .where(ChangeRequest.session_id.in_(ids), ChangeRequest.status == "pending")
        .order_by(ChangeRequest.id)
        .with_for_update(),
    )
    expected = digest(
        {
            "operation": operation,
            "client": [client.id, client.version, client.status, client.trainer_id],
            "purchase": [
                purchase.id,
                purchase.version,
                purchase.status,
                purchase.lifecycle_event_id,
            ],
            "sessions": [
                [position(row).model_dump(mode="json"), row.status, contents[row.id]]
                for row in rows
            ],
            "protected": sorted(str(identity) for identity in protected),
            "eligible": [row.id for row in eligible],
            "requests": [[row.id, row.version, row.status] for row in requests],
        }
    )
    viewed = PackageActionReview(
        clientId=client.id,
        clientVersion=client.version,
        purchaseId=purchase.id,
        purchaseVersion=purchase.version,
        name=purchase.name,
        status=purchase.status,
        operation=operation,
        expected=expected,
        eligible=[position(row) for row in eligible],
    )
    return viewed, client, purchase, eligible, requests
