"""Share Trainer field grants and their identity-bound fingerprint across read envelopes."""

import hashlib
import json


def profile_writable(principal, trainer, *, name=False):
    """Use the command's field-sensitive role and lifecycle authority."""
    return principal.manages_operations or (
        principal.role == "trainer"
        and principal.trainer_id == trainer.id
        and trainer.status == "active"
        and not name
    )


def trainer_scope(principal, trainer, *, email_corrections=False):
    """Fingerprint grants, not mutable profile values or a cached write permission."""
    grants = {
        "coachingNotes": False,
        "personalWrite": profile_writable(principal, trainer),
        "personalNameWrite": profile_writable(principal, trainer, name=True),
        "rates": principal.role == "trainer" or principal.manages("trainerRates"),
        "ownAvailability": principal.role == "trainer"
        and trainer.id == principal.trainer_id
        and trainer.status == "active",
    }
    facts = [
        str(principal.user_id),
        principal.role,
        str(principal.trainer_id),
        str(trainer.id),
        trainer.status,
        *grants.values(),
        principal.manages_operations and email_corrections,
    ]
    # Changes to the subject's permissions must refresh a manager's review,
    # but only changes to the viewer's access should retire that draft.
    if principal.manages_operations:
        facts += [
            principal.manages("trainerGrants"),
            principal.manages("resetTrainerAuthenticators"),
        ]
    else:
        facts += [
            trainer.approve_availability,
            trainer.approve_session_time,
            trainer.approve_session_trainer,
            trainer.approve_weekly_schedule,
            trainer.can_add_client,
            trainer.can_manage_packages,
            getattr(trainer, "can_exchange_health_forms", False),
        ]
    return {
        **grants,
        "authority": hashlib.sha256(json.dumps(facts, separators=(",", ":")).encode()).hexdigest(),
    }
