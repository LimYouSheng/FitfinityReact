"""Only explicit domain operations may select lock-screen copy and eligible roles."""

ALL = ("owner", "admin", "trainer")
TRAINER = ("trainer",)
# A package Trainer following a transfer shares the assigned switch with
# the incoming Trainer, but gets a different lock-screen action.
TRANSFER_OVERSIGHT = ("Session reassigned", "Open OneFitfinity to view the new Trainer.")
ATTENDANCE = {
    "session_completed": ("Session completed", "Open OneFitfinity to view the session."),
    "session_no_show": ("Late / No-show", "Open OneFitfinity to review attendance."),
    "session_corrected": ("Attendance corrected", "Late / No-show changed to Completed."),
}
EVENTS = {
    **{event: (ALL, title, text) for event, (title, text) in ATTENDANCE.items()},
    "permissions": (
        ("admin", "trainer"),
        "Permissions updated",
        "Sign in to OneFitfinity to review your access.",
    ),
    "review_admin": (("owner",), "Approval required", "A new request is awaiting your review."),
    "review_trainer": (
        ("owner", "admin"),
        "Approval required",
        "A new request is awaiting your review.",
    ),
    "approved": (("admin", "trainer"), "Request approved", "Your request has been approved."),
    "rejected": (("admin", "trainer"), "Request rejected", "Your request has been rejected."),
    "superseded": (
        TRAINER,
        "Request could not be applied",
        "Open OneFitfinity to review the latest details.",
    ),
    "assigned": (
        TRAINER,
        "New session assigned",
        "Open OneFitfinity to view your updated schedule.",
    ),
    "removed": (TRAINER, "Session reassigned", "A session has been removed from your schedule."),
    "schedule": (TRAINER, "Schedule updated", "Your upcoming sessions have changed."),
    "package_added": (("owner", "admin"), "Package added", "A Trainer added a package."),
    "trainer_created": (("owner", "admin"), "New Trainer", "A Trainer account was created."),
    "trainer_profile": (TRAINER, "Profile updated", "Your Trainer profile changed."),
    "availability_initial": (
        ("owner", "admin"),
        "Availability submitted",
        "A Trainer submitted availability.",
    ),
    "availability_changed": (
        ("owner", "admin"),
        "Availability updated",
        "Trainer availability changed. Review scheduling.",
    ),
    "trainer_permissions": (("owner", "admin"), "Permissions updated", "Trainer access changed."),
    "trainer_rates": (("owner", "admin"), "Rates updated", "Trainer rates changed."),
    "trainer_deactivated": (
        ("owner", "admin"),
        "Trainer deactivated",
        "A Trainer was deactivated. Review coverage.",
    ),
    "trainer_reactivated": (
        ("owner", "admin"),
        "Trainer reactivated",
        "A Trainer was reactivated.",
    ),
    "replacement": (TRAINER, "Schedule updated", "New sessions were assigned to you."),
    "trainer_reset": (("owner",), "Authenticator reset", "A Trainer authenticator was reset."),
    "client_created": (
        ("owner", "admin"),
        "New client",
        "A trainer added a client. Open OneFitfinity to review.",
    ),
    "client": (TRAINER, "New client assigned", "Open OneFitfinity to view your new client."),
    "unassigned": (
        TRAINER,
        "Client reassigned",
        "A client has been removed from your assignments.",
    ),
    "deactivated": (TRAINER, "Client deactivated", "Your client assignments have changed."),
    "restored": (TRAINER, "Client restored", "Your client assignments have changed."),
    "package": (TRAINER, "New package added", "Open OneFitfinity to view your updated schedule."),
    "package_closed": (TRAINER, "Package deactivated", "Your upcoming sessions have changed."),
    "renewal": (ALL, "Renewal follow-up", "Open OneFitfinity to review a renewal."),
    "pay": (TRAINER, "Remuneration approved", "Your remuneration is ready to view."),
    "rates": (TRAINER, "Session rates updated", "Open OneFitfinity to view your new rates."),
    "email_failed": (ALL, "Email couldn’t be sent", "Open OneFitfinity to review the message."),
    "email_unknown": (ALL, "Delivery couldn’t be confirmed", "Check before sending again."),
}


def stage(session, notice, event, *, proposal=None):
    """Hold only new writes until commit. Savepoint rollback also removes the source row."""
    if event in EVENTS and session.info.get("push_configured"):
        session.info.setdefault("alerts", []).append((notice, event, proposal))
