"""Customer-facing email. Only project approved fields and escape every HTML value."""

from dataclasses import dataclass
from datetime import date
from html import escape


@dataclass(frozen=True)
class EmailContent:
    subject: str
    text: str


GYM_ADDRESS = "105 Clementi Street 12, #01-26\nSingapore 120105"


def email_frame(title, trusted_html, asset_origin=""):
    """Inline styling and solid colours also work without images or gradient support."""
    # Only the configured portal supplies these public, recipient-independent images.
    origin = escape(asset_origin, quote=True)
    masthead = mark = ""
    if origin:
        masthead = (
            '<tr><td align="center" bgcolor="#06070a" style="padding:12px;color:white">'
            f'<img src="{origin}/assets/images/fitfinity-logo.jpg" width="152" height="80" '
            'style="display:block;border:0;color:white" alt="OneFitfinity"></td></tr>'
        )
        mark = (
            '<td width="48" valign="middle">'
            f'<img src="{origin}/icons/icon-192.png" width="36" height="36" '
            'alt="" style="display:block;border:0;border-radius:8px"></td>'
        )
    address = GYM_ADDRESS.replace("\n", "<br>")
    return (
        '<!doctype html><html lang="en"><head><meta charset="UTF-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1"></head>'
        '<body style="margin:0;background-color:#f1f2fb;color:#202438">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">'
        '<tr><td align="center" style="padding:16px 8px">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
        'style="max-width:560px;background-color:#ffffff;font:16px/1.5 Arial,sans-serif">'
        f'{masthead}<tr><td height="6" style="background-color:#642aae;line-height:6px;'
        'background-image:linear-gradient(90deg,#ec086d,#8621d4,#4b2cc1)">&nbsp;</td></tr>'
        '<tr><td align="left" style="padding:24px;overflow-wrap:anywhere;color:#202438">'
        '<h1 style="color:#202438;font-size:26px;line-height:1.2;margin:0 0 18px">'
        f"{escape(title)}</h1>{trusted_html}"
        '<div style="margin-top:24px;padding-top:14px;border-top:1px solid #dfe2ef;'
        'font-size:14px;color:#535974"><table role="presentation" cellspacing="0" '
        f'cellpadding="0"><tr>{mark}<td style="font:14px/1.45 Arial,sans-serif;color:#535974">'
        f'<b style="color:#202438">OneFitfinity</b><br>{address}</td></tr></table></div>'
        "</td></tr></table></td></tr></table></body></html>"
    )


def email_section(title, body):
    """Use table borders and cell padding for mobile clients and Outlook."""
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="border:1px solid #dfe2ef;border-collapse:collapse;margin:16px 0">'
        '<tr><td style="padding:10px 14px;background-color:#f1f2fb;color:#502698;'
        'font:bold 16px/1.4 Arial,sans-serif">'
        f"{escape(title)}</td></tr>"
        '<tr><td style="padding:12px 14px;font:16px/1.5 Arial,sans-serif;'
        f'color:#202438;overflow-wrap:anywhere">{body}</td></tr></table>'
    )


def html_body(content, asset_origin=""):
    """Group related fields from the frozen receipt, escaping every user value."""
    fields = {
        "Trainer": "Session details" if "Date: " in content.text else "Package details",
        "Date": "Session details",
        "Time": "Session details",
        "Package": "Package details",
        "Validity": "Package details",
        "Sessions used": "Package balance",
        "Sessions remaining": "Package balance",
        "Package expiry": "Package balance",
    }
    blocks = []
    title = None
    parts = []

    def flush():
        if parts:
            body = "".join(parts)
            blocks.append(email_section(title, body) if title else body)
            parts.clear()

    text = content.text.rstrip().removesuffix("\n\nOneFitfinity")
    for raw in text.splitlines():
        label, colon, value = raw.partition(": ")
        section = fields.get(label) if colon else None
        if section:
            markup = (
                '<div style="padding:4px 0"><span style="color:#535974;font-size:14px">'
                f"{escape(label)}</span><br><strong>{escape(value)}</strong></div>"
            )
        elif (
            content.subject == "Verify your OneFitfinity email" and raw.isdigit() and len(raw) == 6
        ):
            section = "Verification code"
            markup = f'<strong style="font-size:26px;letter-spacing:3px">{raw}</strong>'
        elif not raw or (content.subject == "Welcome to OneFitfinity" and raw == "Your package"):
            continue
        else:
            if raw.startswith(("If you did not request", "If this wasn't you", "Please contact")):
                section = "Need help?"
            elif not raw.startswith("Hi "):
                section = (
                    "Account update"
                    if content.subject.startswith("Your OneFitfinity")
                    and any(
                        word in content.subject
                        for word in ("authenticator", "password", "login email", "account")
                    )
                    else None
                )
            markup = f'<p style="margin:8px 0;white-space:pre-wrap">{escape(raw)}</p>'
        if section != title:
            flush()
            title = section
        parts.append(markup)
    flush()
    return email_frame(content.subject, "".join(blocks), asset_origin)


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
