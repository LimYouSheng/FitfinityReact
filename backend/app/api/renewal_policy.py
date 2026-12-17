"""Renewal follow-ups depend on remaining usable purchases, not validity ordering."""

from sqlalchemy import Date, and_, func, select

from app.models.people import Client
from app.models.training import CreditDebit, PackagePurchase


def usable_purchase():
    """Include active/upcoming purchases with unspent credits; expiry does not consume credits."""
    used = (
        select(func.count(CreditDebit.id))
        .where(CreditDebit.purchase_id == PackagePurchase.id)
        .correlate(PackagePurchase)
        .scalar_subquery()
    )
    return and_(
        PackagePurchase.status == "active",
        used < PackagePurchase.total_sessions,
    )


def renewal_alternative():
    """Only an unexpired current or queued package can cover future sessions."""
    today = func.timezone("Asia/Singapore", func.transaction_timestamp()).cast(Date)
    return and_(
        usable_purchase(),
        PackagePurchase.stage != "archived",
        PackagePurchase.end_date >= today,
    )


def packages_exhausted():
    """No active purchase has credit left. Never classify a new client with no history as spent."""

    purchases = (
        select(PackagePurchase.id).where(PackagePurchase.client_id == Client.id).correlate(Client)
    )
    return purchases.exists() & ~purchases.where(usable_purchase()).exists()


def client_active():
    """Use in directory filters before counting and paging. Manual status remains authoritative."""

    return (Client.status == "active") & ~packages_exhausted()
