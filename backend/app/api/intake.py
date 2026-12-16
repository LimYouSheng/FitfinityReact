"""Onboarding is independent of manual deactivation and purchase exhaustion."""

from sqlalchemy import exists, func, select

from app.models.assessments import ClientAssessment, ClientAssessmentRevision
from app.models.people import Client, ClientPerson
from app.models.training import PackagePurchase


def completed_form_count():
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
        )
        .correlate(ClientPerson)
        .scalar_subquery()
    )


def client_pending():
    incomplete = exists().where(ClientPerson.client_id == Client.id, completed_form_count() < 11)
    package = exists().where(PackagePurchase.client_id == Client.id).correlate(Client)
    return Client.requires_intake & (Client.status == "active") & (incomplete | ~package)
