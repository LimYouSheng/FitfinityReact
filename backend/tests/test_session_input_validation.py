"""Session and catalogue inputs must fail before entering write and upload workflows."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.api.content import ContentDraft
from app.api.library_schemas import SaveLibrary
from app.api.packages import PackageDraft
from app.api.report_email import report_text
from app.api.report_sharing import automatic_summary
from app.api.session_acknowledgements import SaveAcknowledgement
from app.api.session_booking_review import SaveSessionBooking
from app.api.session_changes import ChangeTime
from app.api.session_media_schemas import SaveRecording
from app.api.session_outcomes import Measurement, SaveOutcome
from app.api.session_plans import PlanItem
from app.api.session_signoffs import SaveSignoff
from app.api.session_summaries import SaveSummary

EXPECTED = "0" * 64


def rejected(model, **values):
    with pytest.raises(ValidationError):
        model.model_validate(values)


def test_booking_and_change_intervals_require_real_dates_and_ordered_clock_values():
    for model, actor in [(SaveSessionBooking, {"trainerId": uuid4()}), (ChangeTime, {})]:
        slot = dict(expected=EXPECTED, date="2028-02-29", startsAt="09:00", endsAt="10:00", **actor)
        model.model_validate(slot)
        for patch in [
            {"date": "2027-02-29"},
            {"startsAt": "0９:00"},
            {"startsAt": "10:00"},
            {"endsAt": "24:00"},
        ]:
            rejected(model, **(slot | patch))


def test_prescriptions_allow_free_text_but_measurements_require_numeric_limits():
    item = dict(
        id="draft-test",
        name="Row",
        weight="Bodyweight",
        reps="8–10",
        rounds="2",
        rest="Until ready",
        customDetails=[],
    )
    PlanItem.model_validate(item)
    for patch in [
        {"name": " \u200b"},
        {"rest": "a\x00b"},
        {"weight": "a" * 101},
        {"customDetails": [{"id": "1", "value": "\u200b"}]},
    ]:
        rejected(PlanItem, **(item | patch))
    row = dict(id=uuid4(), loadKg="0.0001", reps=1000, sets=100)
    Measurement.model_validate(row)
    for weight in [" ", "2e2", "0.00001", 2001, True]:
        rejected(Measurement, **(row | {"loadKg": weight}))


def test_session_text_and_signatures_distinguish_missing_from_optional_text():
    SaveOutcome(expected=EXPECTED, trainerComments="", measurements=[])
    SaveSummary(expected=EXPECTED, summary="🌟" * 20000)
    rejected(SaveOutcome, expected=EXPECTED, trainerComments="a\x00b", measurements=[])
    rejected(SaveSummary, expected=EXPECTED, summary="\u200b \n")
    signature = [[{"x": x, "y": 20} for x in (1, 20, 40)]]
    rejected(
        SaveSignoff, expected=EXPECTED, kind="client", signerName="\u200b", signature=signature
    )
    rejected(
        SaveAcknowledgement,
        expected=EXPECTED,
        method="signature",
        signerName="\u200b",
        signature=signature,
    )
    rejected(SaveAcknowledgement, expected=EXPECTED, method="late_no_show", note="a\x00b")


def test_content_and_package_names_reject_invisible_text_without_truncating_unicode():
    package = dict(name="🌟" * 80, total=365, validityDays=3650, status="active")
    PackageDraft.model_validate(package)
    for patch in [{"name": "\u200b"}, {"name": "a" * 81}, {"total": True}, {"validityDays": 3651}]:
        rejected(PackageDraft, **(package | patch))
    draft = dict(title="Header", key="page/part-1", body="Line 1\nLine 2", status="draft")
    ContentDraft.model_validate(draft)
    for patch in [{"title": "\u200b"}, {"body": "a\x00b"}, {"key": "page//part"}]:
        rejected(ContentDraft, **(draft | patch))


def test_library_and_recording_validate_upload_names_and_metadata_before_reservation():
    upload = dict(name="set.mp4", type="video/mp4", size=1234, sha256=EXPECTED)
    library = dict(name="Back extension", category="Core", status="active", upload=upload)
    recording = dict(
        exerciseId=uuid4(), sessionId=uuid4(), expected=EXPECTED, remove=False, upload=upload
    )
    SaveLibrary.model_validate(library)
    SaveRecording.model_validate(recording)
    for name in [" \u200b", "bad\x00name", "x" * 256]:
        patch = {"upload": upload | {"name": name}}
        rejected(SaveLibrary, **(library | patch))
        rejected(SaveRecording, **(recording | patch))
    rejected(SaveLibrary, **(library | {"name": "\u200b"}))
    rejected(SaveLibrary, **library, description="bad\x00description")
    rejected(SaveRecording, **recording, caption="bad\x00caption")


def test_session_report_preserves_prescribed_counts_and_free_text():
    detail = SimpleNamespace(
        acknowledgementHistory=[],
        session=SimpleNamespace(startsAt="10:00", endsAt="10:01", status="planned"),
        exercisePlan=[
            PlanItem(
                id="a",
                name="Squat",
                weight="",
                reps="1",
                rounds="1",
                rest="2 min",
                customDetails=[],
            ),
            PlanItem(
                id="b", name="Row", weight="", reps="8–10", rounds="2", rest="", customDetails=[]
            ),
        ],
    )
    assert automatic_summary(detail).splitlines() == [
        "Session duration: 1 minute",
        "Planned exercises (2).",
        "- Squat — 1 rep · 1 round · 2 min rest",
        "- Row — 8–10 reps · 2 rounds",
    ]


def test_report_email_reflects_measured_rep_and_set_counts():
    exercise = {
        "name": "Row",
        "points": [
            {"date": "2026-10-01", "load": 10, "reps": 1, "sets": 1},
            {"date": "2026-10-02", "load": 15, "reps": 2, "sets": 3},
        ],
    }
    reviewed = SimpleNamespace(inputs={"client": {"strengthProgress": [exercise]}})
    assert report_text(reviewed).splitlines()[-2:] == [
        "2026-10-01: 10 kg · 1 rep · 1 set",
        "2026-10-02: 15 kg · 2 reps · 3 sets",
    ]
