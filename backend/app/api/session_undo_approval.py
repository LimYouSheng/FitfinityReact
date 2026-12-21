"""Only the explicit restoration of deleted package sessions can be submitted."""

from app.api import package_action_undo
from app.api.admin_supervision import supervised, supervised_recovery
from app.api.package_action_schemas import UndoPackageDeletion


@supervised(
    "clientPackages",
    "undo.clientPackages",
    UndoPackageDeletion,
    receipt=package_action_undo.receipt,
    target=True,
)
def restore_package(session, principal, identity, key, body, *, inspected=None):
    """Restore the batch and reverse any deactivation made in the same command."""
    return package_action_undo.commit(
        session,
        principal,
        identity,
        key,
        body,
        session.info.get("verified_undo_originals", []),
        inspected=inspected,
    )


@supervised_recovery("undo.clientPackages")
def reconcile_package(session, principal, key):
    return package_action_undo.reconcile(session, principal, key)
