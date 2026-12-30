"""Public shapes. Health answers appear only in scoped assessment responses."""

from datetime import date, datetime, time
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    model_validator,
)

from app.schedule_time import clock_end

EndClock = Annotated[time, AfterValidator(clock_end)]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True, hide_input_in_errors=True)


class ErrorDetail(Contract):
    code: str
    message: str
    requestId: str


class ErrorEnvelope(Contract):
    error: ErrorDetail


ERROR_RESPONSES = {
    status: {"model": ErrorEnvelope, "description": description}
    for status, description in {
        400: "Ambiguous or invalid request",
        401: "Session or access credentials expired",
        403: "Operation, origin or CSRF denied",
        404: "Resource unavailable for this account",
        405: "Method unavailable",
        409: "State, version or idempotency conflict; review before retrying",
        413: "Request exceeds the body limit",
        415: "JSON is required",
        423: "Daily authenticator setup or verification required",
        422: "Invalid input; answer and credential values are never echoed",
        429: "Rate limit reached",
        500: "Request failed safely",
        503: "Dependency unavailable",
    }.items()
}


class Live(Contract):
    status: Literal["alive"]


class Ready(Contract):
    status: Literal["ready"]


class DangerZone(Contract):
    trainerRates: StrictBool
    remuneration: StrictBool
    trainerGrants: StrictBool
    resetTrainerAuthenticators: StrictBool = False


class Staff(Contract):
    dangerZone: DangerZone | None = Field(default=None, exclude_if=lambda value: value is None)
    id: UUID
    name: str
    email: str
    role: Literal["owner", "admin", "trainer"]
    trainerId: UUID | None
    adminEmailVersion: int | None = Field(
        default=None, ge=1, exclude_if=lambda value: value is None
    )
    selfProfileAuthority: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class SignedIn(Contract):
    user: Staff
    csrfToken: str
    expiresAt: datetime


class DailyMfaState(Contract):
    serverTime: datetime
    state: Literal["locked", "ready"]
    nextCheckAt: datetime | None


class SessionInfo(SignedIn):
    readCaching: Literal[True] = True
    accessExpiresAt: datetime
    dailyMfa: DailyMfaState | None = None


class SessionBootstrap(Contract):
    csrfToken: str
    expiresAt: datetime


class DailyMfaVerified(Contract):
    verifiedAt: datetime


class AuthChallenge(Contract):
    challenge: Literal["NEW_PASSWORD_REQUIRED", "SOFTWARE_TOKEN_MFA", "MFA_SETUP"]
    expiresAt: datetime
    secretCode: str | None = None


class SignedOut(Contract):
    signedOut: Literal[True]


class PasswordChanged(Contract):
    passwordChanged: Literal[True]
    signedOut: Literal[True]


class RecoveryStarted(Contract):
    message: str


class PasswordReset(Contract):
    passwordReset: Literal[True]
    signedOut: Literal[True]


class PasswordPolicy(Contract):
    minimumLength: Literal[15]
    maximumLength: Literal[128]
    spacesAllowed: Literal[False]
    requiresCharacterMix: Literal[False]
    scheduledRotation: Literal[False]


class MFAPolicy(Contract):
    required: Literal[True]
    method: Literal["totp"]


class AuthPolicy(Contract):
    initialRead: bool = True
    password: PasswordPolicy
    mfa: MFAPolicy
    recovery: Literal["verified_email"]


class ServerClock(Contract):
    serverAt: datetime
    businessDate: date
    timeZone: Literal["Asia/Singapore"]


class ClientSummary(Contract):
    id: UUID
    version: int
    name: str
    kind: Literal["individual", "couple"]
    status: Literal["active", "inactive"]
    trainer_id: UUID | None


class PersonSummary(Contract):
    id: UUID
    version: int
    position: int
    name: str
    birthday: date | None


class ClientDetail(ClientSummary):
    people: list[PersonSummary]


class TrainerSummary(Contract):
    id: UUID
    version: int
    name: str
    status: Literal["active", "inactive"]


class SessionSummary(Contract):
    id: UUID
    version: int
    client_id: UUID
    purchase_id: UUID
    trainer_id: UUID
    schedule_state: Literal["booked", "open"]
    training_date: date | None
    starts_at: time | None
    ends_at: EndClock | None
    status: Literal["scheduled", "planned", "completed", "cancelled"]


class Page[T](Contract):
    items: list[T]
    limit: int
    offset: int
    hasMore: bool


Answers = dict[str, StrictStr | StrictInt | StrictFloat]


class NewAssessment(Contract):
    formId: str = Field(min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9_]*$")
    formVersion: int = Field(gt=0, strict=True)
    expectedPersonVersion: int = Field(gt=0, strict=True)
    expectedClientId: UUID | None = None
    answers: Answers
    event: Literal["draft", "completed"] = "completed"
    previousAssessmentId: UUID | None = None
    expectedPreviousVersion: StrictInt | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def reviewed_occasion(self):
        if (self.previousAssessmentId is None) != (self.expectedPreviousVersion is None):
            raise ValueError("Review the previous assessment before starting a new occasion")
        return self


class SaveAssessment(Contract):
    expectedVersion: int = Field(gt=0, strict=True)
    answers: Answers
    event: Literal["draft", "completed", "correction", "voided"]
    reason: str | None = Field(default=None, min_length=1, max_length=2000)
    expectedPersonVersion: StrictInt | None = Field(default=None, ge=1)
    expectedClientId: UUID | None = None


class AssessmentRevision(Contract):
    id: UUID
    assessment_id: UUID
    revision: int
    previous_revision: int | None
    form_id: str
    form_version: int
    status: Literal["draft", "completed", "voided"]
    event: Literal["draft", "completed", "correction", "voided"]
    assessment_date: date
    assessor_id: UUID
    assessor_name: str
    client_name: str
    client_birthday: date
    answers: Answers
    actor_id: UUID
    actor_name: str
    reason: str | None
    created_at: datetime


class PersonAssessmentRecords(Contract):
    id: UUID
    version: int
    records: list[AssessmentRevision]


class ClientAssessmentRecords(Contract):
    id: UUID
    version: int
    businessDate: date
    people: list[PersonAssessmentRecords]


class FormDefinition(Contract):
    form_id: str
    version: int
    title: str
    source_filename: str
    source_sha256: str
    layout_release: str
    layout_sha256: str
    definition: dict


class Refreshed(Contract):
    refreshed: Literal[True]
    accessExpiresAt: datetime
    expiresAt: datetime


class DirectoryPerson(PersonSummary):
    email: str
    phone_country_code: str
    phone_number: str
    gender: str
    emergency_name: str
    emergency_relationship: str
    emergency_country_code: str
    emergency_number: str


class DirectorySlot(Contract):
    id: UUID
    weekday: int
    starts_at: time
    ends_at: EndClock


class DirectoryPurchase(Contract):
    id: UUID
    version: int
    template_id: UUID
    template_revision: int
    name: str
    total_sessions: int
    validity_days: int
    sessions_per_week: int
    free_gym: bool
    start_date: date
    end_date: date
    purchased_trainer_id: UUID
    trainer_name: str
    trainer_id: UUID
    status: Literal["active", "inactive"]
    stage: Literal["queued", "current", "archived"]
    used: int
    fully_used_at: datetime | None = None
    has_unfinished_cover: bool = False
    schedule: list[DirectorySlot]


class DirectoryClient(ClientSummary):
    intake_pending: bool = False
    intake_remaining: list[int] | None = None
    last_attended_at: datetime | None = None
    start_date: date | None = None
    gender_preference: str
    remarks: str
    people: list[DirectoryPerson]
    purchases: list[DirectoryPurchase]


class OperationalTrainer(TrainerSummary):
    awaiting_first_sign_in: bool = False
    awaiting_availability: bool = False
    availability_pending_approval: bool = False
    email: str
    phone_country_code: str
    phone_number: str
    birthday: date | None
    gender: str
    trainer_type: str
    qualifications: str
    public_profile: bool
    approve_availability: bool
    approve_session_time: bool
    approve_session_trainer: bool
    approve_weekly_schedule: bool
    can_add_client: bool = False
    can_exchange_health_forms: bool = False
    can_manage_packages: bool = False
    availability: list[DirectorySlot]


class DirectoryTrainer(OperationalTrainer):
    peak_rate_cents: int
    off_peak_rate_cents: int


class DirectoryPackage(Contract):
    id: UUID
    version: int
    revision: int
    status: Literal["active", "inactive"]
    name: str
    total_sessions: int
    validity_days: int


class PackagePolicy(Contract):
    minimum: Literal[1] = 1
    maximum: Literal[365] = 365
    sessions: Literal[12] = 12
    days: Literal[90] = 90


class TrainerProfilePolicy(Contract):
    defaultCountryCode: Literal["+65"] = "+65"
    trainerTypes: tuple[Literal["Strength & Conditioning"], Literal["Personal Trainer"]] = (
        "Strength & Conditioning",
        "Personal Trainer",
    )


class OnboardingAvailability(Contract):
    from_: Literal["18:00"] = Field(default="18:00", alias="from")
    to: Literal["19:00"] = "19:00"


class TrainerApprovalDefaults(Contract):
    availability: Literal[True] = True
    sessionTime: Literal[True] = True
    trainerReassignment: Literal[True] = True
    fixedWeeklySchedule: Literal[True] = True
    addClient: Literal[False] = False
    healthFormExchange: Literal[True] = True
    managePackages: Literal[False] = False


class TrainerDefaultRates(Contract):
    peak: Literal[80] = 80
    offPeak: Literal[55] = 55


class TrainerOnboardingPolicy(Contract):
    trainerRates: TrainerDefaultRates | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    availability: OnboardingAvailability = Field(default_factory=OnboardingAvailability)
    approvalDefaults: TrainerApprovalDefaults = Field(default_factory=TrainerApprovalDefaults)


class OwnerApprovalDefaults(Contract):
    availability: Literal[False] = False
    sessionTime: Literal[False] = False
    trainerReassignment: Literal[False] = False
    fixedWeeklySchedule: Literal[False] = False
    addClient: Literal[True] = True
    healthFormExchange: Literal[True] = True
    managePackages: Literal[True] = True


class OwnerTrainerOnboardingPolicy(TrainerOnboardingPolicy):
    approvalDefaults: OwnerApprovalDefaults = Field(default_factory=OwnerApprovalDefaults)
    trainerRates: TrainerDefaultRates = Field(default_factory=TrainerDefaultRates)


class ClientOnboardingPolicy(Contract):
    defaultCountryCode: Literal["+65"] = "+65"
    defaultRelationship: Literal["Spouse"] = "Spouse"
    weeklyFrequencies: tuple[
        Literal[1], Literal[2], Literal[3], Literal[4], Literal[5], Literal[6], Literal[7]
    ] = (1, 2, 3, 4, 5, 6, 7)
    freeGymMinimumFrequency: Literal[2] = 2
    availability: OnboardingAvailability = Field(default_factory=OnboardingAvailability)


class PortalCapabilities(Contract):
    currentPayCycle: str | None = None
    readCaching: Literal[True] = True
    packagePolicy: PackagePolicy
    trainerApprovalWrites: Literal[True] = True
    trainerRateWrites: Literal[True] = True
    trainerEmailWrites: Literal[True] = True
    trainerEmailCorrections: bool = False
    trainerPersonalWrites: Literal[True] = True
    trainerReactivationWrites: Literal[True] = True
    trainerProfilePolicy: TrainerProfilePolicy = Field(default_factory=TrainerProfilePolicy)
    clientPersonalWrites: Literal[True] = True
    clientNoteWrites: Literal[True] = True
    clientCreation: Literal[True] = True
    sessionReads: Literal[True] = True
    sessionBookingWrites: Literal[True] = True
    sessionPlanWrites: Literal[True] = True
    sessionOutcomeWrites: Literal[True] = True
    remunerationWorkflows: bool = False
    exerciseLibraryWorkflows: Literal[True] = True
    progressReportWrites: Literal[True] = True
    sessionAcknowledgementWrites: Literal[True] = True
    sessionSummaryWrites: Literal[True] = True
    sessionChangeWrites: Literal[True] = True
    sessionPostponementWrites: Literal[True] = True
    clientWeeklyScheduleWrites: Literal[True] = True
    trainerDeactivationWrites: Literal[True] = True
    clientAssignmentWrites: Literal[True] = True
    trainerCreation: Literal[True] = True
    trainerOnboardingPolicy: OwnerTrainerOnboardingPolicy | TrainerOnboardingPolicy
    clientRenewalWrites: Literal[True] = True
    sessionUndoWrites: Literal[False] = False
    packageActionWrites: Literal[True] = True
    sessionMediaWorkflows: Literal[True] = True
    packageReactivationWrites: Literal[True] = True
    personalMessages: Literal[True] = True
    clientDeactivationWrites: Literal[True] = True
    clientReactivationWrites: Literal[True] = True
    trainerAvailabilityWrites: Literal[True] = True
    requestResolutionWrites: Literal[True] = True
    requestCancellationWrites: Literal[True] = True
    renewalDismissalWrites: Literal[True] = True
    contentWorkflows: Literal[True] = True
    clientAssessmentWorkflows: Literal[True] = True
    clientOnboardingPolicy: ClientOnboardingPolicy = Field(default_factory=ClientOnboardingPolicy)


class DirectorySnapshot(PortalCapabilities, ServerClock):
    canExchangeHealthForms: bool = False
    schemaVersion: Literal[1]
    viewerId: UUID
    clients: list[DirectoryClient]
    trainers: list[DirectoryTrainer | OperationalTrainer]
    packages: list[DirectoryPackage]


class SessionClient(Contract):
    session_id: UUID
    client_id: UUID
    name: str
    kind: Literal["individual", "couple"]
    person_names: list[str]
