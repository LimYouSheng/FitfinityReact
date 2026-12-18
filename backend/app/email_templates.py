"""Customer-facing email. Only project approved fields and escape every HTML value."""

from dataclasses import dataclass
from datetime import date
from html import escape


@dataclass(frozen=True)
class EmailContent:
    subject: str
    text: str


def html_body(content):
    """Render the frozen plain-text receipt without reading mutable client data."""
    lines = []
    fields = {
        "Trainer",
        "Package",
        "Validity",
        "Sessions used",
        "Sessions remaining",
        "Date",
        "Time",
        "Package expiry",
    }
    for raw in content.text.splitlines():
        label, colon, value = raw.partition(": ")
        if colon and label in fields:
            lines.append(
                '<div style="border-bottom:1px solid #e3e5ed;padding:10px 0">'
                f"<strong>{escape(label)}</strong> &nbsp; {escape(value)}</div>"
            )
        else:
            lines.append(f'<div style="white-space:pre-wrap">{escape(raw) or "<br>"}</div>')
    return (
        '<!doctype html><html lang="en"><head><meta name="viewport" '
        'content="width=device-width, initial-scale=1"></head>'
        '<body style="background:#fff;color:#202438;margin:0;font:16px/1.5 Arial,sans-serif">'
        '<main style="max-width:540px;margin:auto;padding:24px;overflow-wrap:anywhere">'
        '<strong style="color:#5328af">OneFitfinity</strong>'
        f'<h1 style="color:#402095;font-size:22px">{escape(content.subject)}</h1>'
        + "".join(lines)
        + "</main></body></html>"
    )


def display_date(value):
    return date.fromisoformat(value).strftime("%d/%m/%Y")


def balance(values):
    used, total = values["used"], values["total"]
    return f"Sessions used: {used} / {total}\nSessions remaining: {max(0, total - used)}"


def package_summary(values):
    return (
        f"Package: {values['package']}\n"
        f"Validity: {display_date(values['start'])} – {display_date(values['end'])}\n"
        + balance(values)
    )


def attendance(kind, values):
    subject, intro = {
        "session_complete": (
            "Your OneFitfinity session is complete",
            "Your session has been completed.",
        ),
        "session_no_show": (
            "Your OneFitfinity attendance update",
            "Your session was recorded as Late / No-show. "
            "One session has been deducted from your package.",
        ),
        "session_correction": (
            "Your OneFitfinity attendance has been corrected",
            "Your attendance has been updated from Late / No-show to Completed.\n\n"
            "No additional session has been deducted.",
        ),
    }[kind]
    lines = [intro, "", f"Date: {display_date(values['date'])}", f"Time: {values['time']}"]
    if kind != "session_correction":
        lines.append(f"Trainer: {values['trainer']}")
    lines.extend([balance(values), f"Package expiry: {display_date(values['end'])}"])
    if kind == "session_no_show":
        lines.extend(["", "Please contact your trainer if this is incorrect."])
    return subject, "\n".join(lines)


def render(kind, values):
    if kind == "authenticator_reset":
        actor = "An Admin" if values.get("actor_role") == "admin" else "The Owner"
        return EmailContent(
            "Your OneFitfinity authenticator reset was started",
            f"{actor} started an authenticator reset and signed you out on all devices. "
            "Once the reset is complete, sign in with your password "
            "and set up Microsoft Authenticator again.\n\n"
            "If you did not request this, contact the Owner immediately.\n\nOneFitfinity\n",
        )
    if kind in {"password_changed", "login_email_changed"}:
        field = "password" if kind == "password_changed" else "login email"
        action = "changed" if kind == "password_changed" else "updated"
        return EmailContent(
            f"Your OneFitfinity {field} has changed",
            f"Your {field} was {action} successfully.\n\n"
            "If this wasn't you, contact your administrator immediately.\n\nOneFitfinity\n",
        )
    name = values["name"].strip()
    if kind == "client_welcome":
        subject = "Welcome to OneFitfinity"
        body = (
            f"Welcome to OneFitfinity! Your trainer is {values['trainer']}.\n\nYour package\n"
            + package_summary(values)
            + "\n\nYour trainer will help you arrange your sessions. No app login is required."
        )
    elif kind == "session_reminder":
        subject = "Your OneFitfinity session is tomorrow"
        body = (
            "Your training session is tomorrow.\n\n"
            f"Date: {display_date(values['date'])}\nTime: {values['time']} SGT\n"
            f"Trainer: {values['trainer']}"
        )
    elif kind == "trainer_termination":
        subject = "Your OneFitfinity account has been deactivated"
        body = (
            "Your trainer account has been deactivated.\n\n"
            "Please contact the team if you have any questions."
        )
    elif kind == "package_added":
        subject = "Your new OneFitfinity package"
        body = (
            f"Your new package has been added.\n\nTrainer: {values['trainer']}\n"
            + package_summary(values)
        )
    elif kind == "package_update":
        subject = "Your OneFitfinity package update"
        body = package_summary(values)
    elif kind in {"session_complete", "session_no_show", "session_correction"}:
        subject, body = attendance(kind, values)
    elif kind == "progress_report":
        subject = "Your OneFitfinity progress report"
        body = values["report"].strip()
    else:
        raise ValueError("Unsupported email event")
    return EmailContent(subject, f"Hi {name},\n\n{body}\n\nOneFitfinity\n")
