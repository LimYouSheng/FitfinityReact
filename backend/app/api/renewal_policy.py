"""Renewal follow-ups depend on remaining usable purchases, not validity ordering."""

from sqlalchemy import and_, func, select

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
