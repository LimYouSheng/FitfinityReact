"""Onboarding is independent of manual deactivation and purchase exhaustion."""

from sqlalchemy import exists, func, select, tuple_
from sqlalchemy.orm import aliased

from app.models.assessments import ClientAssessment, ClientAssessmentRevision
from app.models.people import Client, ClientPerson
from app.models.training import PackagePurchase


def completed_form_count():
    newer = aliased(ClientAssessment)
    superseded = (
        exists()
        .where(
            newer.client_person_id == ClientAssessment.client_person_id,
            newer.form_id == ClientAssessment.form_id,
            tuple_(newer.created_at, newer.id)
            > tuple_(ClientAssessment.created_at, ClientAssessment.id),
        )
        .correlate(ClientAssessment)
    )
    return (
        select(func.count(func.distinct(ClientAssessment.form_id)))
        .join(
            ClientAssessmentRevision,
            (ClientAssessmentRevision.assessment_id == ClientAssessment.id)
            & (ClientAssessmentRevision.revision == ClientAssessment.version),
        )
        .where(
            ClientAssessment.client_person_id == ClientPerson.id,
            ClientAssessmentRevision.status == "completed",
            ~superseded,
        )
        .correlate(ClientPerson)
        .scalar_subquery()
    )


def client_pending():
    incomplete = exists().where(ClientPerson.client_id == Client.id, completed_form_count() < 11)
    package = exists().where(PackagePurchase.client_id == Client.id).correlate(Client)
    return Client.requires_intake & (Client.status == "active") & (incomplete | ~package)
