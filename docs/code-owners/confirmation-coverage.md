# Confirmations and interrupted saves

*Review · 28 December 2026, 05:43 SGT*

Start with the [UI and interaction guide](../ui-ux/index.md) for the wider app, including entry, navigation, filters, permissions, files and delivery. Use this map to compare a change with every other screen that makes the same decision. [Business rules](../business-rules.md#br-009) define the behaviour. The [technical guide](technical-behavior.md#interaction-feedback) explains recovery. The [developer worksheet](../uat/developer.md#shared-rule-checks) covers device checks.

## Counting screens

The [screen directory](#screen-directory) lists **22 signed-in screens** with a decision about a business record or account. A screen is a named task the user can open. A new record and an existing record have separate entries. A staff member’s own profile and a manager’s view have separate entries because they allow different changes. A profile includes its tabs, and Session Overview includes its plan, notes, signing and video dialogs. Add Package is a separate multi-step task, even when opened from the client.

Count a screen once per rule, regardless of role combinations, theme, viewport, number of buttons or how many times a popup opens. Counts overlap. **All** means every screen in the directory. The counts describe where a rule applies. They do not measure how many physical screens have passed testing.

## Shared decisions

| Rule | Screens | Screen IDs | Expected behaviour |
| --- | ---: | --- | --- |
| Return before submitting | 22 | All | Keep the current confirmation and the entries behind it. Pause the primary action until both access and the relevant details have been checked. Keep Cancel available through a failed read. Recheck on reconnect. An unchanged result enables the action without submitting. |
| Cancel during a check | 22 | All | Cancel or Close ends that decision. A late reply cannot restore it, submit it or show a changed-record notice for it. Closing a confirmation does not by itself discard the underlying editor. |
| Two-button confirmation | 22 | All | Where there is a pair, the two buttons share the padded footer equally. The primary action is on the right. Inline Edit, Cancel and Save controls keep their section sizes. |
| After submitting | 22 | All | Accept one deliberate submission. While the confirmation owns a pending write, disable its actions and show one inline spinner. Keep the background still. Returning cannot replay the write. |
| Interrupted reply | 22 | All | Never report a definite failure solely because a reply was lost. Where a receipt exists, use the original identity and request for the bounded checks in BR-009. Do not add another recovery button. Password changes, email codes, signatures and file sharing follow their specific verification and consent rules. |
| Creation result | 7 | A1 A3 C1 C3 L1 L3 L5 | After success, dismiss the form and confirmation, show feedback and reveal the created row on its actual page. Clear destination filters and search, including matching filters, and keep normal sorting. A purchase belongs in its client’s package list. |
| Protect a creation popup from accidental dismissal | 4 | A1 A3 C1 C3 | In the creation form, tapping the shade does not request a discard. Use the close control and follow the existing leave decision when changes would be lost. |
| Login email | 5 | A2 A4 A5 A6 A7 | Review the proposed address before requesting a code. A changed or cancelled request cannot verify its replacement. Showing a profile does not itself grant access to change the address. |
| Reset Authenticator | 2 | A2 A4 | Recheck the selected staff account and current permission. Do not enable Reset through a keyboard submission while the return check is running. |
| Edit existing Trainer availability | 1 | A5 | An eligible active Trainer keeps the proposed blocks during a temporary check and compares changed saved hours at the next review. A3 collects initial hours. A4 displays existing availability read-only. |
| Leave while previewing a change | 2 | A4 C2 | When checking a replacement Trainer or a reactivation date, Cancel remains available. A Leave decision hides progress behind it. Stay retains the work. Leave retires the preview, even if its reply arrives later. A submitted change stays protected. |
| Trainer matching on the final step | 2 | C1 C3 | Reconnect a failed match on the final review just as on the matching step. Keep the chosen schedule through a temporary check and require a deliberate submission. |
| Selected package terms | 2 | C1 C3 | If buying a package, wait for the selected template and match, even when the template is off the first page. Keep the reviewed offer still. Withdraw a changed decision once. Creating a client without a package does not require a match. |
| Renewals | 2 | M1 M2 | A changed or closed follow-up invalidates the open removal decision. Removing a follow-up does not deactivate the purchase. |
| Pay approval | 2 | P1 P2 | Review the applicable amounts and eligibility before approval. A late result cannot confirm a cancelled review. Close a rejected approval before refreshing details and show one result. A list read cannot confirm an uncertain approval. Approve All has its own amount check. |
| New profile access after rejection | 3 | A4 A5 C2 | If a new purchase, status or permission changes the profile’s access, a successful authorized read replaces the old view. Show the unsaved result once. Never compare old entries with another access scope. A failed read cannot claim that current details are visible. |
| Another change after a rejection | 8 | A2 A4 A5 A6 C2 L2 L4 L6 | When an editor compares saved and proposed values, use the latest checked values for the same record. A status-only action must not describe another user’s changed fields as your edits. |
| Exercise plan and recording | 1 | S1 | If a plan save removes a recording, report both effects together. Opening and cancelling Previous Plan cannot move unsaved work onto someone else’s revision. Check an unsubmitted recording decision against its reviewed exercise and session. An already open preview may finish playing after expiry. Reopening must pass the current check. |
| Reconnect during a multi-page check | 3 | C1 C3 P1 | Resume the failed reads needed for the decision, including an off-page template or the first pay page. Wait for every relevant result. Keep Cancel available throughout. |
| Return after a failed account read | 3 | A5 A6 A7 | Once a profile or personal email check recovers, use the latest checked details on the next return. An old retry must not replace a newer result or hide a still-valid decision. |
| Health forms | 1 | C2 | A worksheet belongs to the selected person and revision. Keep it on unrelated refreshes. Retire an obsolete completion or import review. Save Draft is an explicit health-form feature. Ordinary open profile edits are unsaved input. |
| Access or identity changes | 22 | All | If only editing access ends, hide unavailable actions and retain the readable draft. The API decides a submission from an existing review. On loss of read access or login, hide the affected work immediately. A temporary check alone never counts as a loss of access. |
| Invalid input | 18 | A1 A2 A3 A4 A5 A6 A7 A8 C1 C2 C3 S1 L1 L2 L3 L4 L5 L6 | Focus the first invalid field and clear its error when corrected. Keep the other fields and their errors in place. |
| Unsaved work | 18 | A1 A2 A3 A4 A5 A6 A7 A8 C1 C2 C3 S1 L1 L2 L3 L4 L5 L6 | Compare the [current input](../../src/app/edits.js) with the values shown at the start of the edit. Opening, focusing and background reads alone leave ordinary Save disabled and require no Leave warning. Restoring the original values has the same result. Preserve recovery of an unresolved submission. |
| Definitive version rejection | 8 | A2 A4 A5 A6 C2 L2 L4 L6 | Submit the originally reviewed version. A background read cannot replace it. On rejection, withdraw the obsolete review, read the authorised details and explain once that the edit did not save. Keep authorised input for the next review where supported. |
| Overlapping session edits | 1 | S1 | Follow [the session rule](../business-rules.md#br-010). Cancel the overlapping edit to see current saved details. |

When fields fail validation, keep them editable. A definite rejection can explain that the change was not saved. An unanswered request cannot establish that outcome.

## Screen directory

| ID | Screen | Decisions and implementation |
| --- | --- | --- |
| A1 | Add Admin | [Create Admin](../../src/features/staff/CreateAdminDialog.jsx) |
| A2 | Admin profile as Owner | [Details, permissions and status](../../src/features/staff/AdminManagementPage.jsx), [email](../../src/features/account/ProfileEmailEditor.jsx), [authenticator](../../src/features/staff/AuthenticatorSecurity.jsx) |
| A3 | Add Trainer | [Create Trainer](../../src/features/trainers/AddTrainerPage.jsx) |
| A4 | Trainer profile as manager | [Information, rates and permissions](../../src/features/trainers/TrainerProfilePage.jsx), read-only availability, [deactivate](../../src/features/trainers/TrainerDeactivationDialog.jsx), [reactivate](../../src/features/trainers/TrainerReactivationButton.jsx), email and authenticator |
| A5 | Trainer’s own profile | [Own information](../../src/features/trainers/TrainerProfilePage.jsx), email and [availability](../../src/features/trainers/TrainerAvailabilityEditor.jsx) within access. The public visibility setting stays hidden. |
| A6 | Owner’s own profile | [Information and email](../../src/features/owner/OwnerProfilePage.jsx) |
| A7 | Admin’s own profile | [Personal email](../../src/features/account/StaffAccountPage.jsx) |
| A8 | Change Password | [Change and sign out](../../src/features/account/ChangePasswordPage.jsx) |
| C1 | Add Client | [Create with or without a package](../../src/features/clients/ClientOnboardingForm.jsx) |
| C2 | Client profile | [Information](../../src/features/clients/ClientGeneralInformation.jsx), [notes](../../src/features/clients/ClientEditableText.jsx), [weekly schedule](../../src/features/clients/FixedWeeklySchedule.jsx), [assessments](../../src/features/clients/ClientAssessments.jsx), [import](../../src/features/clients/AssessmentPdfExchange.jsx), [deactivation](../../src/features/clients/ClientDeactivationButton.jsx), [reactivation](../../src/features/clients/ApiClientReactivationButton.jsx), [purchase actions](../../src/features/clients/ApiPackageActionButton.jsx) and [permanent reassignment](../../src/features/clients/ReassignTrainerDialog.jsx) |
| C3 | Add Package to an existing client | [Purchase or renewal](../../src/features/clients/RenewPackageDialog.jsx) using the same [selected offer](../../src/features/clients/usePackageChoices.js) as C1 |
| S1 | Session Overview | [Booking](../../src/features/sessions/useSessionSchedule.js), [postponement](../../src/features/sessions/SessionChangeDialogs.jsx), [plan](../../src/features/sessions/ExercisePlanEditor.jsx), [previous plan](../../src/features/sessions/PreviousPlanDialog.jsx), [recording](../../src/features/sessions/ExerciseVideoDialog.jsx), [notes and summary](../../src/features/sessions/SessionNotes.jsx) and [signing](../../src/features/sessions/SessionDetailsPage.jsx) |
| M1 | Dashboard | [Renewal follow-up](../../src/features/messages/RenewalDismissal.jsx) |
| M2 | Messages | [Follow-ups and message details](../../src/features/messages/MessagesPage.jsx), [Undo](../../src/features/messages/MessageUndo.jsx) and existing [request](../../src/features/messages/RequestReview.jsx) or [Admin review](../../src/features/messages/AdminApprovalInbox.jsx) records where available |
| P1 | Pay cycle | [Approve All](../../src/features/remuneration/ApproveAll.jsx) |
| P2 | Trainer remuneration breakdown | [Individual approval](../../src/features/remuneration/RemunerationPage.jsx) |
| L1 | New package template | [Create package](../../src/features/setup/PackagesPage.jsx) |
| L2 | Package template details | [Edit or change status](../../src/features/setup/PackagesPage.jsx) |
| L3 | New exercise | [Create exercise](../../src/features/exercises/ExerciseLibraryPage.jsx) |
| L4 | Exercise details | [Edit or change status](../../src/features/exercises/ExerciseLibraryPage.jsx) |
| L5 | New content | [Create content](../../src/features/content/ContentManagementPage.jsx) |
| L6 | Content details | [Edit or publish](../../src/features/content/ContentManagementPage.jsx) |

## Shared controls and exclusions

The [revision check](../../src/hooks/useConflictReview.js) and [comparison](../../src/components/ConflictReview.jsx) support the eight screens with saved and proposed values. C2 includes the [client route](../../src/features/clients/ClientProfileRoute.jsx) and [server-backed schedule](../../src/features/clients/ApiFixedWeeklySchedule.jsx).

The [router](../../src/App.jsx), [decision provider](../../src/components/ActionConfirmationProvider.jsx), [dialog](../../src/components/ConfirmDialog.jsx), [client decisions](../../src/features/clients/useClientDecision.js) and [session decisions](../../src/features/sessions/useSessionDecision.js) serve several rows. [Client profile](../../src/features/clients/ClientProfilePage.jsx) and [tabs](../../src/features/clients/ClientProfileTabs.jsx) share the same C2 entry. [Creation return](../../src/hooks/useCreationReturn.js) identifies the new row.

- [Leave or stay](../../src/components/EditGuardProvider.jsx) and signed-in Sign Out are shared navigation decisions. They add zero business screens. The [daily unlock](../../src/features/account/DailyMfaScreen.jsx) has one separate sign-out prompt outside the signed-in count.
- [Install help](../../src/features/account/InstallApp.jsx), [diagnostics](../../src/components/ReturnDiagnostics.jsx), [signature viewing](../../src/features/sessions/SessionAcknowledgement.jsx) and [native export](../../src/features/sessions/SessionSummaryExport.jsx) use dialogs without adding a business decision screen. Native sharing needs a deliberate gesture.
- Demo-only reset in [the shell](../../src/components/AppShell.jsx) and [local reactivation](../../src/features/clients/ClientReactivationDialog.jsx) add zero live screens.

## Verification

[Coverage checks](../../src/components/confirmationCoverage.test.js) compare the directory and rule counts and flag unlisted direct dialog owners. [Return tests](../../src/components/ActionConfirmationProvider.test.jsx) exercise pause, failed return reads, reconnect, dismissal, duplicate resume events and submitted actions. [Content creation](../../src/App.catalogue.test.jsx) and [editing](../../src/features/content/ContentManagementPage.test.jsx) also check a verified result arriving after reopening. Screen tests cover the individual business decisions. A matching count does not verify the logic in a new caller. Trace it through its actual route and add a regression before updating the map. Physical app switching, browser restoration and installed-device results belong in the role worksheets.
