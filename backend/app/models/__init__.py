"""Register model metadata for migrations and repositories."""

from sqlalchemy import CheckConstraint

from app.database import Base
from app.models import (
    admin_management,
    admin_requests,
    api,
    assessment_pdf,
    assessments,
    authentication,
    communications,
    email_changes,
    email_delivery,
    evidence,
    media,
    owner_profile,
    package_actions,
    people,
    push,
    session_attribution,
    session_media,
    session_mutations,
    session_signoffs,
    staff,
    training,
)

for table in Base.metadata.tables.values():
    if "version" in table.c:
        table.append_constraint(CheckConstraint("version > 0", name="positive_version"))
    if "actor_name" in table.c:
        table.append_constraint(
            CheckConstraint("length(btrim(actor_name)) > 0", name="actor_name_required")
        )
    for prefix in ("phone", "emergency"):
        code, number = f"{prefix}_country_code", f"{prefix}_number"
        if prefix == "emergency":
            code = "emergency_country_code"
        if code in table.c and number in table.c:
            number_check = (
                f"{number} ~ '^[0-9 ()-]+$' "
                f"AND length(regexp_replace({number}, '[^0-9]', '', 'g')) >= 6 "
                f"AND length(regexp_replace({code} || {number}, '[^0-9]', '', 'g')) <= 15"
            )
            if table.name in {"client_people", "trainers"}:
                number_check = f"({number} = '' OR ({number_check}))"
            table.append_constraint(
                CheckConstraint(
                    f"{code} ~ '^\\+[1-9][0-9]{{0,2}}$' AND {number_check}",
                    name=f"{prefix}_format",
                )
            )


__all__ = [
    "email_delivery",
    "admin_management",
    "admin_requests",
    "api",
    "assessments",
    "authentication",
    "communications",
    "email_changes",
    "evidence",
    "media",
    "owner_profile",
    "package_actions",
    "people",
    "push",
    "session_attribution",
    "session_media",
    "session_mutations",
    "session_signoffs",
    "assessment_pdf",
    "staff",
    "training",
]
