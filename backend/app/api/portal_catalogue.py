"""Bounded catalogue summaries and separately authorized complete selected records."""

from math import ceil
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field
from sqlalchemy import func, select

from app.api.dependencies import authorized_transaction
from app.api.exercise_library import project, project_with_media
from app.api.library_schemas import CATEGORIES, LibraryExercise
from app.api.portal_snapshot import consistent_read
from app.api.schemas import ERROR_RESPONSES, Contract, DirectoryPackage, SessionInfo
from app.auth.errors import AuthError
from app.models.media import MediaAsset
from app.models.people import Trainer
from app.models.training import Exercise, PackageTemplate, PackageTemplateRevision

router = APIRouter(prefix="/api/portal", tags=["Portal reads"], responses=ERROR_RESPONSES)
PAGE_SIZE = 10


class ExerciseSummary(Contract):
    id: UUID
    name: str
    category: str
    status: Literal["active", "inactive"]
    version: int
    mediaType: str | None


class CataloguePage(Contract):
    identity: SessionInfo
    resource: Literal["packages", "exercises"]
    subject: UUID | None
    selection: bool = Field(default=False, exclude_if=lambda value: not value)
    page: Annotated[int, Field(ge=1)]
    pageCount: Annotated[int, Field(ge=1)]
    total: Annotated[int, Field(ge=0)]
    query: str
    status: Literal["", "active", "inactive"]
    category: str
    categories: list[str]
    items: list[DirectoryPackage | LibraryExercise | ExerciseSummary]


def package_statement(session, principal):
    if not principal.manages_operations:
        own = session.get(Trainer, principal.trainer_id)
        if own is None or own.status != "active" or not own.can_add_client:
            raise AuthError("forbidden", "Package catalogue access is unavailable.", 403)
    latest = (
        select(func.max(PackageTemplateRevision.revision))
        .where(PackageTemplateRevision.template_id == PackageTemplate.id)
        .correlate(PackageTemplate)
        .scalar_subquery()
    )
    # Preserve inconsistent templates so they fail explicitly instead of disappearing.
    return select(PackageTemplate, PackageTemplateRevision).outerjoin(
        PackageTemplateRevision,
        (PackageTemplateRevision.template_id == PackageTemplate.id)
        & (PackageTemplateRevision.revision == latest),
    )


@router.get(
    "/catalogue/{resource}", response_model=CataloguePage, operation_id="readPortalCataloguePage"
)
@consistent_read
def catalogue(
    resource: Literal["packages", "exercises"],
    request: Request,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    subject: UUID | None = None,
    query: Annotated[str, Query(max_length=100)] = "",
    status: Literal["", "active", "inactive"] = "",
    category: Annotated[str, Query(max_length=80)] = "",
    selection: bool = False,
):
    if (
        (selection and (resource != "packages" or subject or status != "active"))
        or (subject and (page != 1 or query or status or category))
        or (resource == "packages" and category)
    ):
        raise AuthError("INVALID_REQUEST", "Review the catalogue selection.", 422)
    with authorized_transaction(
        request, include_identity=True, require_binding=True, consistent_read=True
    ) as (
        session,
        principal,
        identity,
    ):
        return scoped_catalogue(
            session,
            principal,
            identity,
            resource,
            page,
            subject,
            query,
            status,
            category,
            selection,
        )


def scoped_catalogue(
    session,
    principal,
    identity,
    resource,
    page=1,
    subject=None,
    query="",
    status="",
    category="",
    selection=False,
    *,
    details=None,
):
    packages = resource == "packages"
    model = PackageTemplate if packages else Exercise
    statement = package_statement(session, principal) if packages else select(Exercise)
    if not packages and not principal.manages_operations:
        statement = statement.where(Exercise.status == "active")
    if subject:
        statement = statement.where(model.id == subject)
    if status:
        statement = statement.where(model.status == status)
    if category:
        statement = statement.where(Exercise.category == category)
    if query.strip():
        searchable = (
            PackageTemplateRevision.name if packages else Exercise.name + " " + Exercise.description
        )
        statement = statement.where(
            func.lower(searchable).contains(query.strip().lower(), autoescape=True)
        )
    total = session.scalar(select(func.count()).select_from(statement.subquery()))
    if subject and total != 1:
        raise AuthError("not_found", "This catalogue entry is unavailable.", 404)
    page_count = max(1, ceil(total / PAGE_SIZE))
    current_page = min(page, page_count)
    statement = (
        statement.order_by(
            model.id if selection else model.id.desc() if packages else Exercise.created_at.desc(),
            model.id,
        )
        .offset((current_page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
    )
    if packages:
        items = []
        for template, revision in session.execute(statement):
            if revision is None:
                raise AuthError("directory_incomplete", "Package details are unavailable.", 503)
            items.append(
                DirectoryPackage(
                    id=template.id,
                    version=template.version,
                    revision=revision.revision,
                    status=template.status,
                    name=revision.name,
                    total_sessions=revision.total_sessions,
                    validity_days=revision.validity_days,
                )
            )
    elif subject:
        items = [project(session, row) for row in session.scalars(statement)]
    elif details is not None:
        items = []
        joined = statement.outerjoin(MediaAsset, MediaAsset.id == Exercise.media_id).add_columns(
            MediaAsset
        )
        for exercise, media in session.execute(joined):
            details.append(project_with_media(exercise, media))
            items.append(
                ExerciseSummary(
                    id=exercise.id,
                    name=exercise.name,
                    category=exercise.category,
                    status=exercise.status,
                    version=exercise.version,
                    mediaType=media.content_type if media else None,
                )
            )
    else:
        statement = statement.outerjoin(
            MediaAsset, MediaAsset.id == Exercise.media_id
        ).with_only_columns(
            Exercise.id,
            Exercise.name,
            Exercise.category,
            Exercise.status,
            Exercise.version,
            MediaAsset.content_type.label("mediaType"),
        )
        items = [
            ExerciseSummary.model_validate(row) for row in session.execute(statement).mappings()
        ]
    return CataloguePage(
        identity=identity,
        resource=resource,
        subject=subject,
        selection=selection,
        page=current_page,
        pageCount=page_count,
        total=total,
        query=query,
        status=status,
        category=category,
        categories=[] if packages else CATEGORIES,
        items=items,
    )
