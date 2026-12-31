# OneFitfinity UI and interaction guide

*Review · 31 December 2026, 11:52 SGT*

Look up the task in the [screen directory](#screen-directory), then check every row that names it. If a change affects a shared control, follow the other screen IDs in that row. For example, changing a date filter in Sessions also calls for a check in client history and Messages. The calendar period selector has a different job.

[Business rules](../business-rules.md) define what is allowed. The [Oracle](../../tests/visual/oracle/screens.json) shows the approved appearance. This guide connects them across live workflows. [Confirmation coverage](../code-owners/confirmation-coverage.md) gives the detailed decision and interrupted-save checks, including return from another app. [Notifications](../code-owners/notifications.md) defines recipients and delivery.

## How to read counts

There are **32 task screens**. **Signed in** covers 30, including eight lists and the 22 tasks in [Decisions](../code-owners/confirmation-coverage.md#screen-directory). **All** includes the two entry screens too. One task can have several tabs, steps, roles, dialogs and display sizes. A client’s Progress chart, for example, belongs to C2. Opening an existing client’s Add Package wizard starts C3. Signed in + G2 adds daily unlock to the signed-in screens. A screen counts once per rule even if it uses a control several times. A row describes where to check the rule when the feature is available. It grants no access and records no test pass.

The Oracle column uses the state number from the reference inventory. A range includes its endpoints. Each state is filed once, under its main example. Shared examples apply wherever that control occurs. A dash means the inventory has no dedicated state for the task. Inspect its component and interaction tests. Views of an existing legacy record do not authorize a new workflow.

## Screen directory

| ID | Task and owner | Oracle states |
| --- | --- | --- |
| G1 | [Sign in](../../src/features/account/SignInPage.jsx), invitation, setup, recovery and installation help | 2 3 5 12 13 |
| G2 | [Daily unlock](../../src/features/account/DailyMfaScreen.jsx) | 4 |
| D1 | [Admins](../../src/features/staff/AdminDirectory.jsx) | 103 104 333 |
| D2 | [Trainers](../../src/features/trainers/TrainersPage.jsx) | 22 138 |
| D3 | [Clients](../../src/features/clients/ClientsPage.jsx) | 20 21 137 |
| D4 | [Sessions](../../src/features/sessions/SessionsPage.jsx) | 23 251 303 337 |
| D5 | [Package catalogue](../../src/features/setup/PackagesPage.jsx) | 34 |
| D6 | [Exercise Library](../../src/features/exercises/ExerciseLibraryPage.jsx) | 95 96 |
| D7 | [Content](../../src/features/content/ContentManagementPage.jsx) | 105 106 |
| D8 | [Remuneration cycles](../../src/features/remuneration/PayCycleList.jsx) | 99 |
| A1 | Add Admin | 329 331 |
| A2 | Owner managing an Admin | 39 40 261 265 269 271 273 275 277 281 285 293 295 325 |
| A3 | Add Trainer | 52-57 |
| A4 | Manager viewing a Trainer, including Assigned Clients | 36-38 41 257 259 263 267 279 287 289 291 307 323 |
| A5 | Trainer’s own profile and availability | 42-45 109 110 |
| A6 | Owner’s own profile | 7 9-11 |
| A7 | Admin’s own profile | 223 224 |
| A8 | Change Password | 8 |
| C1 | Add Client, including an optional first package | 46-49 |
| C2 | Client profile, including assessments, packages, sessions and progress | 24-33 50 51 249 309 343 |
| C3 | Add Package or renew for an existing client | 35 58-61 |
| S1 | Session Overview, plan, notes, recordings, signing and sharing | 62-78 186 213 215-222 235-238 243-245 253 255 297 299 301 315 317 327 341 |
| M1 | Dashboard, Calendar, day details and renewal preview | 14-19 107 305 339 |
| M2 | Messages, details and available follow-up actions | 79-94 193 311 313 335 |
| P1 | Pay cycle and Trainer list | 100 111 116 117 |
| P2 | Trainer remuneration breakdown | 101 102 112-115 |
| L1 | New package template | — |
| L2 | Package template details | — |
| L3 | New exercise | 97 |
| L4 | Exercise details | 98 |
| L5 | New content | — |
| L6 | Content details | — |
| Shared | Account menu, status examples, sign out, maintenance and service unavailable | 6 108 283 319 321 |

For A1 through L6, the [decision directory](../code-owners/confirmation-coverage.md#screen-directory) links each task to its implementation. Shared examples belong to the [app shell](../../src/components/AppShell.jsx), [status badge](../../src/components/StatusBadge.jsx) and [router](../../src/App.jsx). They add no screen.

## Entry, navigation and layout

| Behaviour | Screens | IDs | Compare |
| --- | ---: | --- | --- |
| Identity and theme | 32 | All | Use OneFitfinity on user-facing surfaces, the shared logo, readable disabled text and a visible keyboard focus indicator in both themes. Keep the same hierarchy on phone, iPad and desktop. |
| Rotation and resizing | 32 | All | The [installed app](../../src/components/DeviceOrientationLock.jsx) requests landscape on iPad and portrait on phones where supported. Keep the current task usable in portrait on iPad if the system rotates. Keyboard and split-view resizing must not interrupt work. |
| Entry and verification | 2 | G1 G2 | Full-width primary action, inline progress and banner feedback. Verify the requested step. G1 includes initial password change, setup and recovery. G2 protects the existing workspace during daily verification. Keep it private until verified. |
| Password entry | 2 | G1 A8 | Show the applicable password rules at the new-password field. Keep first sign-in and password recovery separate from changing a signed-in password. A successful change on A8 ends the current login. |
| Sign out | 31 | Signed in + G2 | Request confirmation. Cancel leaves the current account in place. A successful sign-out clears private navigation and work. Daily unlock retains its own sign-out target. |
| Navigation and Back | 30 | Signed in | Dashboard first, one open menu category at a time. Preserve applicable filters, page, tab, scroll and chart selection for this account. Back returns to the source context. Close a child decision before leaving its parent. Guard unsaved input. |
| Profile menu | 30 | Signed in | Route My Profile to A5, A6 or A7 for the signed-in role. Keep diagnostics and device notification choices local to the current account and device. |
| Safe app updates | 30 | Signed in | A requested [update](../../src/components/AppUpdateGate.jsx) waits for a safe point. Editing, a focused field, a dialog, pending work, an unresolved save or lack of connectivity can delay it. Recheck when the blocker clears. Never discard work to update. |
| Record layout | 30 | Signed in | Use square-corner sections in loading, reading and editing states. Keep labels distinct from values and headings. Long names and larger browser font sizes must leave statuses and controls legible. Use the [shared sizes](../business-rules.md#action-sizing-approval) for section actions and compact pencils. |
| Anchored help | 8 | A2 A3 A4 A5 C2 D4 M1 S1 | Keep the [explanation](../../src/components/AnchoredHelp.jsx) aligned to its icon as the viewport or text changes. Open below when space allows and above when needed. Keep the arrow on the icon while scrolling. Hover on desktop or activate by keyboard or touch. Dismiss without opening the row or changing a permission. |
| Banner timing | 32 | All | A [timed banner](../../src/components/NotificationProvider.jsx) lasts six seconds. Mouse hover, keyboard focus or holding the message pauses the countdown. Releasing a press resumes the remaining time unless focus still holds it. Errors remain until dismissed or replaced. A dismissal affects only that banner. |

## Reading, finding and opening records

| Behaviour | Screens | IDs | Compare |
| --- | ---: | --- | --- |
| Loading and errors | 32 | All | Distinguish starting the app, checking a connection and confirmed maintenance. Maintenance has the gear and automatic recovery. A network error alone does not establish maintenance. Inside the signed-in header, keep the offline cloud beside Home and show the green check briefly after confirmed recovery. Respect reduced motion. |
| Partial refresh | 30 | Signed in | Keep still-authorized values and the real page structure. Shimmer missing text only, leave unknown statuses neutral and keep progress local to the active control. A failed read in one section must not replace the workspace. On the three profile menus (A2, A4, C2), keep the tabs visible. Wait for the status before offering Deactivate or Reactivate. Keep a known status during a background check. |
| Paged results | 14 | D1 D2 D3 D4 D5 D6 D7 D8 A4 C1 C2 C3 S1 M2 | Filter and order before [paging](../../src/app/pagination.js). Ordinary lists show ten per page. Show the filtered total where available. A new filter starts at the first page. Returning restores the prior selection. Embedded pickers and tabs count under their parent. |
| Opening record rows | 12 | D1 D2 D3 D4 D5 D6 D7 D8 A4 C2 P1 P2 | Tap the body of a [record row](../../src/components/RecordRow.jsx) to open its destination. Embedded controls act independently. Keep a keyboard route to the same detail. Static information has no row action. Messages have separate flag and read controls. |
| Directory search | 3 | D1 D2 D3 | Match the advertised fields. Keyboard selection fills the search. Dismiss suggestions without leaving the list. Active records lead. Admins and Trainers sort by name within status. The main Clients list also orders by first purchase start, latest first, then name. |
| Other searches | 6 | A4 D4 D6 D7 S1 M2 | Use the [search control](../../src/components/SearchInput.jsx) with the relevant limit. Wait for composed input. Changing search must not briefly show another query’s results as matches. M2 and the S1 picker distinguish an empty source from no matches. A4, D4, D6 and D7 use their existing single empty message. |
| From and To | 3 | C2 D4 M2 | Use the shared [date filter](../../src/components/DateFilterField.jsx). Check both bounds before applying. Preserve date order and the remaining filters. An undated Open session follows its own eligibility rule. |
| Missing time or Trainer | 4 | M1 D4 S1 C2 | In Sessions and client session lists, outline the row in blue when either value is missing. Show Open session and Needs trainer as amber text. Keep a dated booking in its regular place, including in History. Calendar groups dated gaps under Needs trainer without counting an extra Trainer. Session Overview uses static text with no Trainer link until assigned. Use the existing Edit, Save and Confirm actions. |
| Session ordering | 2 | D4 C2 | Upcoming starts with the nearest eligible visit. History starts with the most recent. Open leads where eligible. In D4 All, unfinished visits ascend before finished visits in reverse order. Not completed includes Planned and Not planned in the selected period. |
| Opening Dashboard | 1 | M1 | On a fresh launch to Dashboard, slide the content in from the right once. Keep the app header and navigation still. Skip motion for reduced motion, a direct link to another view and later visits. Start the full name below the greeting and let long names wrap clear of the shortcuts. |
| Add Client shortcut | 2 | M1 D3 | With **Add and Edit Clients**, a Trainer can open the same Add Client form from Dashboard or Clients. Only show **Add package now** with **Manage Client Packages**. |
| Calendar | 1 | M1 | Weekly starts today and spans seven days. Operations see counts and Trainers see appointments. Month uses Monday alignment. Open a booked day in context. Align status and chevron. Empty days have no action. |
| Profile links and cover | 4 | M1 D4 S1 C2 | Align the purple person-and-arrow icon to the bottom of the name for both Trainers. In client session rows, place it by the covering Trainer. Open only authorized records. On S1 the entire Client or Trainer field is the target outside Edit. The help icon never follows the link. |
| Pending status | 8 | D2 D3 D4 M1 A4 A5 C2 S1 | In Trainers and Clients, centre Pending vertically beside the full name. Keep 6 px between the longest visible line and the pill when the name wraps. Keep the profile guidance. D3 keeps the status filter. Assigned Clients omits Pending and keeps “Client inactive” for inactive clients. Calendar and D4 omit onboarding pills. S1 uses one combined pill when both are pending, in the wide header or above names on compact layouts. |
| Inactive badges | 15 | D1 D2 D4 D5 D6 A2 A4 A5 A6 A7 C2 L2 L4 M1 S1 | Match the [neutral badge](../../src/components/StatusBadge.jsx) in Oracle state 108 wherever an account, client, exercise or package shows Inactive. Pending keeps its amber treatment. The main Clients list dims inactive rows without an Inactive badge. Content uses its own publication statuses. |
| Pending requirements | 3 | A4 A5 C2 | [Link a requirement](../../src/components/PendingGuidance.jsx) to an available tab or person. The current destination and requirements with no available destination are plain text. A permitted read-only tab can still be a link. First Sign-in describes the Trainer’s own outstanding step. Pending intake alone never blocks eligible signing. |
| List after creation | 7 | D1 D2 D3 D5 D6 D7 C2 | Clear the destination’s search and filters even when they match the new row. Reveal and outline that row on its sorted page. Wait for the destination before closing and showing the banner. No extra receipt, blank frame or jump to row one. A purchased package appears in the client’s Package tab. |

## Forms, permissions and edits

| Behaviour | Screens | IDs | Compare |
| --- | ---: | --- | --- |
| Account and record access | 30 | Signed in | Check the current account, grant, assignment and record status on entry, before saving and when access changes. Show only permitted actions. A direct link, cached tab or message cannot grant access. If only editing rights end, hide unavailable actions and preserve the readable draft and open decision. Hide private work immediately when viewing rights or login end. A temporary check alone must not sign the user out. |
| Save and Leave | 18 | A1 A2 A3 A4 A5 A6 A7 A8 C1 C2 C3 S1 L1 L2 L3 L4 L5 L6 | Under BR-067, test untouched, changed and restored fields, selections, files and rows. Disable ordinary Save until input changes. Enter follows the same check. Warn on a protected exit only if input would be lost. A pending receipt keeps its original recovery action. |
| Validation | 18 | A1 A2 A3 A4 A5 A6 A7 A8 C1 C2 C3 S1 L1 L2 L3 L4 L5 L6 | Ready creation forms can validate on Create or Continue. Focus the first invalid field, preserve other input and clear each error when corrected. Keep required selections, access and loading checks in force. |
| Personal information | 8 | A1 A2 A3 A4 A5 A6 C1 C2 | Required fields start with a pink border. Invalid fields use a stronger border and optional fields start neutral. Show the field to correct, preserve valid entries and keep the affected step open. In C1 and C2 a couple has separate identities and answers. Gym membership is a yes/no choice. |
| Couple selection | 1 | C2 | Keep both names in the header. General Information and Health & Assessments share the same [selected person](../../src/features/clients/ClientPersonSelect.jsx). Keep entries, answers and files with that person and package information with the couple. Individual profiles omit the selector. Add Client labels the two people Client 1 and Client 2. |
| Dates and filters | 12 | A1 A2 A3 A4 A5 A6 C1 C2 C3 D4 M2 S1 | Keep keyboard and touch choices inside the viewport. Use the shared [date field](../../src/components/DateField.jsx) and local calendar dates. Unselected days have no fill or border in either theme. Distinguish keyboard focus, the selected date and disabled dates. Calendar’s period switch and fixed paper forms have their own layouts. |
| Selection menus | 23 | A1 A2 A3 A4 A5 A6 C1 C2 C3 D1 D2 D3 D4 D6 D7 D8 L3 L4 L5 L6 M1 M2 S1 | Keep [option lists](../../src/components/SelectField.jsx) inside the viewport. Arrow keys move through enabled choices. Enter selects. Escape closes the menu without submitting the form. Omit hidden options. This count covers signed-in fields and filters outside the date picker. |
| Editable suggestions | 3 | A3 A4 A5 | Trainer type accepts typed text and [suggestions](../../src/components/SuggestionField.jsx). Choosing a suggestion restores focus. Closing the list keeps the typed value. |
| Weekly availability | 4 | A3 A5 C1 C3 | Use the same [availability editor](../../src/components/AvailabilityEditor.jsx). Keep From and To within their own equal columns with a gap before Add Time, even on phones. Show an unconfirmed save once in the banner. Check start, end and overlapping blocks. Keep a Trainer’s own editing rights separate from a manager reading the saved hours. |
| Client and package creation | 2 | C1 C3 | Validate the current step, keep entries when stepping back and match both parties’ times. Available from is the earliest date. Validity starts with the first scheduled session. Check the offer and match again before creation. Losing package access must not create a purchase. |
| Shared client permissions | 7 | A2 A3 A4 A5 C1 C2 C3 | Checked permits an action within scope. Unchecked blocks it. Add and Edit Clients, Manage Health Forms and Manage Client Packages remain independent. The separate scheduling grant is Manage Schedules for Trainers and Manage Sessions and Schedules for Admins. A first package requires package authority. A permitted reader can still view forms with no edit, completion, import or export controls. |
| Permission explanations | 4 | A2 A3 A4 A5 | [Explain both states](../../src/components/ApprovalSetting.jsx) without toggling the box. Distinguish viewing from granting. A2 starts with Default, Library & Content and the red Danger Zone collapsed. Opening or closing one group preserves the others and all unsaved choices. A3 sets initial Trainer grants. A5 is read-only for grants. |
| Staff identity | 5 | A2 A4 A5 A6 A7 | A separate email change uses verification. Keep the old login until verified. A cancelled or superseded request cannot authorize the next address. The Owner or the affected staff member can finish an authorized change. Keep login email separate from ordinary contact edits. The two [email code actions](../../src/features/account/StaffEmailVerification.jsx) share the row equally and stack when space is too narrow. A single action fills the row. |
| Trainer profile | 2 | A4 A5 | An active Trainer can edit their mobile number, birthday, gender, type and qualifications. Keep their name locked and omit the public visibility setting in self-service. Manager changes depend on the relevant grant. A4 lists each assigned client once, with Individual or Couple. Package details belong in C2. |
| Cover and ownership | 5 | D3 M1 D4 S1 C2 | Cover alone gives temporary read-only client details and permitted work on the assigned visit. The package Trainer keeps oversight. A substitute who hands off before completion loses that booking and temporary access. Independent rights to another purchase for the same client still apply. |
| Library management | 9 | D5 D6 D7 L1 L2 L3 L4 L5 L6 | Keep View where access is read-only, including during loading. A placeholder must not briefly offer Edit or show a creation form for an existing record. Use the relevant library grant for changes. When editing rights end, keep the authorised fields visible and preserve entries until exit. Release the navigation guard on exit. Keep any submitted change tied to its original result. A template edit preserves purchased terms. Exercises have category, status and optional media. Content has its own key, body and publication status. Reopening an exercise or template after a lost reply must preserve which action was submitted. An unresolved status change cannot open a details editor. |
| Search in collapsed filters | 8 | D1 D2 D3 D4 D6 D7 A4 M2 | Count Search only for nonblank trimmed input. Where the empty message changes with filters, use the same criteria. Preserve the typed value. The exercise picker in S1 has no collapsed filter summary. |

## Decisions and results

Popup headers share one [close control](../../src/styles.css) across confirmations, editors, calendar details and Messages. At widths up to 600 CSS pixels the tap area is 48 × 48 and reaches the top right corner. The × and its 40 × 40 keyboard focus ring stay centred 22 pixels from each edge. Wider screens keep a 40 × 40 button inset by 2 pixels. Check that tapping near the bottom left of the phone target works, the title and neighbouring actions remain clear and a disabled × stays disabled.

| Behaviour | Screens | IDs | Compare |
| --- | ---: | --- | --- |
| Button hierarchy | 22 | Decisions | Distinguish compact Edit and section actions from the [confirmation footer](../../src/components/ConfirmDialog.jsx). Paired decisions share its padded width equally with an 8px gap. The primary action stays on the right and keeps its width when busy. |
| Opening a review | 2 | A4 C2 | While checking Trainer deactivation, package reactivation or permanent reassignment, keep the original action still. Show missing information in the dialog, keep its primary action disabled and allow Cancel. A late result must leave the next edit untouched. |
| First interaction after loading | 9 | A2 A4 A5 A6 A7 C1 C2 C3 S1 | For controls that directly [track the current review](../../src/hooks/useReviewLifetime.js), try the first enabled action immediately after the screen appears. Keep its result while the same review is active. Ignore it after dismissal or a change of record. Compare a fast file selection and a fast deactivation review with the same actions after the screen settles. |
| Leaving a creation popup | 4 | A1 A3 C1 C3 | Only × asks whether to leave a changed form. Stay keeps the step and fields. Leave discards them. The wizard Back action goes to the preceding step. Tapping outside, changing fields or a history gesture must not trigger the warning. |
| Protected editing dialogs | 3 | A4 C2 S1 | Use explicit controls for [protected dialogs](../business-rules.md#br-051) including replacement choices, package changes, editable health forms, import review, signing and editable session video. Outside taps, Escape and history gestures leave them open. A picker can close independently. |
| Dismissing a preview | 3 | M1 M2 S1 | Calendar details, Messages and read-only video previews allow a deliberate outside click. A gesture that starts inside the dialog and ends outside must leave it open. The top [dialog](../../src/components/ModalPortal.jsx) owns keyboard focus. |
| Creation sequence | 7 | A1 A3 C1 C3 L1 L3 L5 | One short question. Cancel returns to the entered form. Confirm disables repeat submission and owns the only spinner. Leave the background still until the destination is ready. Preserve any invitation warning. |
| Unsaved input | 22 | Decisions | Keep unfinished edits in their current editor when a decision is cancelled. Leaving and discarding ends that edit. Reopening shows the saved details. A deliberate Save as Draft on a health form is separate. See [leave, cancel and recovery](../code-owners/confirmation-coverage.md#shared-decisions) for the task-specific exceptions. |
| App return before Confirm | 22 | Decisions | Keep an unsubmitted decision in place during the check. Cancel stays available. Only enable confirmation when the same action remains valid. Returning never submits the action. A late response cannot reopen a cancelled decision. |
| After Confirm | 22 | Decisions | Show one inline spinner on the submitting action. Protect the write from double taps and dismissal. Keep other controls and data still. Distinguish a rejected edit, an unknown outcome and a successful change whose follow-up read failed. |
| Rejection and review | 22 | Decisions | Use the originally reviewed version. On refusal, close the obsolete decision and any obsolete parent popup before refreshing. Use one sentence naming the record, the unsaved outcome and what to review. Name a specific change only when the new read confirms it. Show current details if available. Preserve valid inline work for comparison where supported. Field validation stays in the editor. A failed read must not invent current details. |
| Lost reply | 22 | Decisions | For commands with receipts, [BR-009](../business-rules.md#br-009) allows up to three checks within ten seconds. Keep the original request. Report an unresolved outcome once in one short sentence. A deliberate press of the same action checks again. Only confirmed absence permits an identical retry. No additional recovery button or automatic replacement write. Follow the specific rules for credentials, consent and files. |
| Deactivation | 5 | A2 A4 C2 L2 L4 | Compare the [six deactivation flows](#deactivation-flows). Use the red Deactivate action and keep it disabled with one spinner during the write. Keep the result banner visible if success returns to a list. |
| Deactivate and delete | 1 | C2 | Enable deletion only when upcoming sessions qualify. The separate Delete Sessions action starts a fresh eligibility check. If none qualify, explain why, disable confirmation and offer no Undo. Check the actual count and use the correct singular or plural. Deactivation on its own creates no Undo. Deactivation with deletion has one message and one 24-hour Undo restoring both together. |
| Library feedback and current details | 3 | L2 L4 L6 | Describe the action that succeeded. Editing an inactive template is a save. Removing an exercise attachment is a save with removal. Reserve deactivation and reactivation for status changes. After an authorized newer read, show current saved details without replacing unsaved edits. A rejected edit gets one banner. |
| Package and session counts | 9 | D5 L1 L2 C1 C2 C3 M2 P2 S1 | Use the [recorded count](../../src/utils/count.js) to choose singular or plural. A one-session, one-day offer reads “1 session” and “1 day” in setup, purchase review, details and notices. Check zero, one and several in renewal messages, pay approval and exercise summaries. Keep existing messages readable. |
| Booking and exercise plan | 1 | S1 | Respect known permissions even while loading. Edit hides Share and Postpone. Cancelling restores them. Keep Trainer time and reassignment choices distinct within one reviewed edit. Previewing a previous plan cannot overwrite newer work. Copied exercises leave any videos on the original visit. |
| Signing and attendance | 1 | S1 | Show when signing opens. Keep client and Trainer evidence distinct. Only an eligible assigned Trainer completes the visit. Late / No-show and corrections retain their own labels and evidence. A correction must not consume another credit. |
| Pay | 3 | D8 P1 P2 | The list filters by year and month of the cycle end and by Current or Closed, with no amounts or completion count. Reveal amounts on the relevant detail view. Check eligibility and reviewed amounts before individual approval or Approve All. Trainers can view their own breakdown only. |

### Deactivation flows

Check these six paths on five screens. The Client profile contains two independent actions. Use Cancel first and verify that nothing changes. Then confirm once, wait for the result and reopen the record to check its status.

- **Admin (A2).** The profile menu explains that the Admin will be signed out on all devices. The account and its history remain. Check for one “Admin deactivated.” warning on success.
- **Trainer (A4).** Show each outstanding booking in the existing deactivation dialog. Put **Assign Later** first with an amber clock and a divider above eligible Trainers. When none are available, keep the dropdown enabled with that single option selected. Otherwise start with **Select replacement**. Hide the red instruction after the first selection, including on later pages. Opening the dropdown alone keeps it visible. Do not show the instruction when every booking is already decided. Keep Deactivate disabled until every row has a decision. Keep the existing single spinner, result banner and return to Trainers.
- **Client (C2).** The profile menu checks active purchases. Compare zero, one and several. Deactivation affects those packages and preserves sessions and credits. The assigned Trainer retains viewing access. Both deactivation and reactivation keep the banner on return to Clients.
- **Purchased package (C2).** On Client → Package, keep the [disabled bin](../../src/features/clients/ClientPackageFlows.test.jsx) visible while the purchase loads for a user who can manage it. Remove it if the client has no current purchase. Once loaded, follow the purchase status and the user’s permissions. With no eligible upcoming sessions, there is no deletion checkbox. Otherwise compare keeping sessions, deleting them later and deleting them together with the package deactivation. Only the combined action restores both in a single Undo. Check the message, restored bookings and purchase status.
- **Package template (L2).** On Package Template details, [reserve blank space](../../src/features/setup/PackagesPage.test.jsx) until the saved status determines whether to show the bin or Reactivate. The template becomes inactive and existing purchases keep their terms.
- **Exercise (L4).** Use the bin on the exercise. The exercise becomes inactive for new plans and remains in existing plans.

## Files, messages and delivery

| Behaviour | Screens | IDs | Compare |
| --- | ---: | --- | --- |
| Health forms | 1 | C2 | Choose the correct person first. Keep field identity across the 11 forms, draft, completion, import and fillable PDF. Recheck the person and form revision before applying changes. A picker cancellation leaves the record unchanged. Profile and worksheet exports share one preparation for the same person and form revisions. A change to Remarks alone keeps that preparation. After a lost reply, wait for an explicit retry using the original request key. When the file picker returns, keep the selection through an unrelated update. Discard it if the person, worksheet revision or access changed. |
| File preparation and handoff | 2 | C2 S1 | Show progress on the active control while the surrounding view stays still. Require a deliberate action to share. If the user leaves, access ends or the printable details change during ZIP preparation, stop the old download. A private note change does not change the report. A handoff already made belongs to the device. Surface an unavailable picker or failed preparation. Handing files to the device does not establish recipient delivery. |
| Client-facing reports | 2 | C2 S1 | Use the approved white OneFitfinity PDF layout. Progress is a shared report. Keep Open PDF and its instructions together through unrelated reads. Withdraw both when the approved report changes. Session wording follows attendance and completion. Exclude personal notes. Share files sends the PDF and separate video files in one handoff. Download ZIP keeps them together. Without clips use Share PDF or Download PDF. |
| Recording and playback | 1 | S1 | For saved video, show the availability information and permitted actions as soon as known. Keep the time placeholder local while loading. Never flash Record or Attach first. Keep the open preview playing through expiry. Block reopening after expiry. If a selected attachment becomes unavailable, require deliberate deselection before export. See [BR-049](../business-rules.md#br-049). |
| Exercise instructions | 1 | S1 | Compare the saved plan, previous plan, summary, recording captions and PDF. Preserve rest instructions such as “2 min” and “30–45 sec”. Convert a whole number of seconds only when the units are clear. An empty prescription stays empty. |
| Renewal follow-up | 2 | M1 M2 | Opening and cancelling preserves the follow-up. Confirmed removal updates the Dashboard count and Messages together. Removing a reminder leaves the purchase and credits intact. |
| Message detail | 2 | M1 M2 | Name the action and actor where applicable. Group related changes in one message and show each old and new value clearly. Link only to accessible records. Keep personal read state separate from shared actions. When removing an unread renewal follow-up, finish the personal read attempt before automatically closing. Check an immediate reload and verify that an unrelated message stays open. Search the visible reassignment wording as that reader, including “to you” for the incoming Trainer. Check the results before and after paging. |
| Message read state | 1 | M2 | Flagging a row pins it without opening it. Closing a previously unread message marks it read unless the recipient chose Mark as Unread. Check All, Unread, Read and the unread count together. |
| Attendance and quiet actions | 2 | S1 M2 | Completion, Late / No-show and corrections have distinct Messages for the approved recipients. Recording saves, outcomes, summary edits and opening WhatsApp stay quiet and provide no Undo. Keep booking alerts. |
| Notification channels | 30 | Signed in | Distinguish immediate banner feedback from a durable Message, email or device alert. Check the [event matrix](../code-owners/notifications.md) for recipient, enabled event and device consent. An action banner alone does not prove delivery. |

## Worked comparisons

| Example | Screens | IDs | What to check |
| --- | ---: | --- | --- |
| Add Package from two places | 2 | C1 C3 | Start from new-client setup and from an existing client. Compare the same offer, time windows, matching, Back, final review and destination. General Information belongs to C1. |
| Rejected change and lost reply | 3 | C2 A4 S1 | Have another authorized user change the reviewed record. The stale popup closes and the current record takes its place. Separately interrupt the reply after saving. Check the original result before making any claim about success or failure. |
| Filter and navigate | 3 | D4 M1 S1 | Reach the same visit from Sessions and a calendar day. Compare the client, time, cover and status. Back restores the correct starting point. Onboarding details appear in the overview. |

## Maintaining this guide

1. Start at the [router](../../src/App.jsx) and the shared component. Trace every live caller, including read-only roles, a second route to the same task and any nested popup. Use the existing business rule and comparable screens to resolve differences. Escalate a genuine missing policy before changing the interface.
2. Check the ordinary path, an invalid value, cancellation, double tap, delayed response, interruption and return. Check another user changing the same record separately. Record the cause once and list every affected screen.
3. Compare phone, iPad portrait and landscape, and desktop in both themes. Include keyboard, touch, long names, wrapped text and a narrow viewport. Watch the transition as well as the final frame. A flash, a second spinner or an obsolete decision returning is a failure.
4. Update affected rows and the [coverage checks](../../src/components/confirmationCoverage.test.js). The shared-control check maps the callers of seventeen rules to their parent tasks. Follow shared forms through every entry point, including the availability step reused by C1 and C3. A new state needs a home in the directory. A new task needs a count and applicable rules. Keep approved screenshots unchanged unless the visual change is approved.
5. Record physical and provider results separately in [Developer UAT](../uat/developer.md). Use the [staff checklists](../uat/README.md) for normal use. The map checks scope. Runtime tests establish behaviour.
