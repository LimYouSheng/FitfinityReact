# Owner — Developer AWS acceptance worksheet

*Documentation review · 26 December 2026, 18:14 SGT*

| Test session | Fill in |
| --- | --- |
| Tester / date | |
| Developer AWS website URL | |
| Deployed revision supplied by organiser | |
| Test account / receiving email address | |
| Device manufacturer and model | |
| Exact operating system version | |
| Browser name and exact version | |
| Overall result: Pass / Fail / Blocked / Not tested | |
| Browser tab or installed app | |
| Partner for two-person checks | |
| Test client / purchase / session names | |

Use the deployed **developer AWS website**, with real sign-in, email and saved records. Use only designated test accounts, inboxes, clients and files—not real customer records. Confirm with the organiser that sign-in uses the developer Cognito service, changes save to the developer database and recordings use developer storage.

Write **Pass / Fail / Blocked / Not tested** in Result. Leave it blank until checked. Record what happened, screenshots and delays in Remarks. After saving, refresh and check from a fresh sign-in or second permitted device. Cancel/rejected actions must leave saved information unchanged. Mark a disabled feature or unavailable prepared record **Blocked**; do not switch to demo mode.

Trainer A has Manage Schedules off. Trainer B has it on. each has a different assigned client. Trainer C is the replacement account. The organiser supplies separate lifecycle/deletion records, older/expired examples and a closed pay cycle. Do not change device time. Assisted interruption checks must be arranged for the developer environment without disrupting other users.

**Navigation check.** Operations lists Sessions, Clients and Trainers. System lists Profile, Messages and Admin. Management starts with Packages, followed by Exercise Library and Content Management.

## Owner and Trainer walkthrough

**Offline startup.** With the app already installed, disconnect before opening it. Check for “Checking your connection…” and reconnect without tapping or refreshing. Confirm that normal preparation resumes or the appropriate authentication screen appears. Repeat with the app hidden and return after reconnecting. An existing workspace should keep its screen and drafts.

**Verification and layout check.** Sign in on phone and iPad. At Multi-factor authentication, check the borderless back chevron. Type a code and check that both the placeholder and entered digits are centered. Verify should show its spinner in place. On the returning daily lock, check the name, top-left door icon and accessible Sign out action. Keep the old workspace covered until verification succeeds. Compare the loaded and editing states of Session Details, Messages, Clients and health forms in both themes. Sections should have square corners and controls should stay rounded.

Run [the stateful regression](../development.md) with `npm run test:master` before device acceptance. It checks a new Trainer invitation through the synthetic provider and signs in with that exact address. Verify real inbox receipt separately in LIVE-02. Changing a Trainer’s address uses a separate verification code. The automated export compares the PDF and recording bytes at the simulated native picker. Confirm receipt and playback separately.

**Navigation and repeat presses.** Edit the Owner profile, use browser Back and choose Stay. Cancel the confirmation, check the draft and reopen Save. Press Save Changes twice quickly and verify one change after reload. After rescheduling, use View message and check the exact booking. Back should return to the booking. Forward should reopen the same message. Dismissing a banner alone leaves the receipt unread. Start another edit before opening a shortcut and verify Stay preserves the new draft.

**Popup draft checks.** Repeat on a phone, iPad and desktop. On iPad check both orientations in the installed app and Safari when the device allows rotation. In Add Client, Add Trainer, Add Admin and a client’s Add Package, change a field. With the keyboard open, switch fields, use a dropdown and date picker, scroll, tap the shade, press Escape and try browser Back within the portal. Check that the draft remains on the same step and no warning opens. Use X, choose Stay, verify the entered values, then use X and Leave. Check the directory or profile for unintended writes.

Repeat the outside taps after drawing each signature, while recording a clip, on its unsaved preview, after changing a form answer, during import review, and after choosing a replacement Trainer or a reactivation date. Verify the work remains usable. Finish or cancel explicitly. A tap on the shade should still close a read-only message or calendar detail. See [BR-051](../business-rules.md#br-051).

**Two staff editing one session.** Use separate browser profiles for the Trainer and Owner. Repeat with an Admin who can apply the change directly. Leave the Trainer reading a session while the other person saves a summary. Check for the latest text within the next two-minute check while the session is visible and connected. Then stop at the Trainer’s Save Summary confirmation. Have the other person save different text first. Confirm on the Trainer device and verify the conflict and intact draft. Copy any text to keep before cancelling. Cancel should reveal the saved version. Repeat with both people confirming together. Only one edit may win. Reopen on both devices and check the same saved text, original signatures, credits and pay.

**Interrupted work.** Start a plan, disconnect, type a custom exercise and reconnect. Keep both exercises intact through Cancel and Save. After an interrupted read, reselect the session. Verify the offline indicator clears and the draft remains. Cancel and check the latest saved details. Repeat with personal notes and the client summary. Confirm no save occurred during reconnection. Repeat quick presses on import, plan save, signing and completion. Verify one original PDF, one plan, one signature per signer, one credit used and one pay entry. Reopen a popup immediately after dismissing it. Check motion in both themes and with reduced motion. Never use real client records.

Start a fresh pass with a unique test Trainer address and new synthetic client. Check [mail readiness](../deployment/email.md#developer-walkthrough-mail-preflight) before generating notices. No reset is required. Deactivation retains historical records and the login address. If retiring a Trainer, review every affected booking and assign an available replacement before confirming. Delete Upcoming Sessions applies only to eligible unacknowledged bookings. It cannot erase completed evidence.

The new package must begin after today in Singapore. Signing requires the scheduled start time to have arrived. Use a separate existing eligible test session for a same-day check and record it separately from the continuous walkthrough.

Use the same designated Trainer, client, purchase and session throughout. Record the package balance and session ID before signing. Keep codes, signatures, health data and private media out of shared evidence.

| Step | Action | Check |
| --- | --- | --- |
| 1 | Open My Profile, edit a contact field and save. Reopen after sign-in. | Contact change persisted. Login and role stay the same. Test a new login address only with a designated account. |
| 2 | Add a Trainer with availability and a rate. Check that all four permissions start checked as Owner. Keep Add and Edit Clients enabled. Check the Pending filter and profile before sign-in and again after the password change. Complete MFA on the Trainer account. | Only **First Sign-in** appears until verification. When availability is also missing, check that both requirements use matching pills and clear independently. Reopen the directory and check that the Trainer moved from Pending to Active. Sign-out leaves the Trainer Active. |
| 3 | Create a package template, then add an individual client with a date of birth. Review the start date, weekday, session length, Trainer and end date before purchase. | Match all generated dates, counts, ownership and times against Calendar and the client’s upcoming sessions. No duplicate purchase. |
| 4 | Open the client’s Health & Assessments as Owner. Check that only Export and Import appear in the PDF toolbar. Leave the toolbar visible, then select the export icon (Share All 11 Forms). Close and reopen it without creating a second export. Download the archive or share the PDFs. Fill a field digitally, preserve names and use Import Forms on the individual PDFs. Review, confirm and reopen the draft. Verify that the PDF toolbar still shows only the two icons. Test cancellation and a return from the file picker. Busy feedback stays inside the selected control. | Eleven fillable PDFs. Only the selected person’s answers appear. Correct person, field and original retained. Check the replacement warning. Import a completed form alongside a draft, clearing a previously saved answer. Both become Draft and the cleared answer stays blank after reload. Unselected forms stay unchanged. Complete each again and verify intake status. A wrong person or flattened scan must fail safely. A voided form blocks the whole batch without changing either record. |
| 5 | As the invited Trainer, create a second client. Return to the first client’s eligible session. Plan an exercise, record a short clip and wait for autosave. Reopen the session and play the clip. | The session still belongs to the first client. Check picture and requested audio after a fresh login. |
| 6 | Enter Personal Notes and a separate client summary. Have the client sign, then Trainer Sign and Complete Session. Reopen the session. | Both signatures persist. Status is completed and the purchase consumes exactly one credit. |
| 7 | Open Remuneration for that Trainer and pay cycle. Compare against the pre-session count and amount. | The session is counted once at the applicable rate. Completing a session does not approve payroll. |
| 8 | Select the client summary and video. Tap Share files, choose the designated test recipient and inspect what arrived. | Open the PDF and play the recording on the receiving device. Record the app and file types. A picker opening alone proves no delivery. |

Repeat the walkthrough in both themes. On a phone, verify that the closed drawer leaves no shadow along the left edge. Check the avatar menu and the email pencil on an account with verified address changes enabled. In each signature field draw, erase using the top-right icon and sign again. Confirm that a failed recording can be retried without duplicating the exercise or the saved clip.

For a second pass, create a Trainer without availability and a client without a package. Check that each directory shows only Pending. Check both Trainer notices and the creation prompt for Pending. Open the profiles for outstanding cards. Verify Availability is read-only while Manage Schedules is off. Enable it and save a slot as the Trainer. Add the package and complete the 11 forms per person in either order. With only a package, check that the assignment notice makes no Active claim. Verify Pending in the session list and detail, then reopen after the final form and check Active. Each finished requirement disappears immediately. The profile header stays when the final card disappears.

## Sign-in and account access

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-001 | Open Sign in in a browser. Check Install OneFitfinity under Forgot password? and dismiss the offer or instructions. Check that an installed window hides Install. Sign in. Refresh the page. Sign out, then press Back. Also leave an unsaved Remarks draft, sign into a designated Admin account in another tab, and return to the original tab while navigating. | You see only your permitted information. Private pages do not return after sign-out. The original tab settles on the verified replacement account without remaining on a loading screen; the Owner draft is unavailable to Admin. | | |
| UAT-002 | Try a wrong password, wrong code and expired code. Then sign in correctly. | Clear errors appear. Correct details let you sign in; another person’s information never appears. | | |
| UAT-003 | For an approved fresh Owner, check for one “Your OneFitfinity staff account” email with the correct portal, seven-day temporary password, Microsoft Authenticator instructions and OneFitfinity Owner link. Use that invitation for initial setup. Keep credentials out of evidence. Try fewer than 15 characters, a space, then a valid 15–128-character password. | Invalid passwords are rejected. A valid password works. Authenticator setup cannot be skipped. | | |
| UAT-004 | Change your password: try the wrong current password, mismatched confirmation, then correct details. Sign in again. | Only the valid change succeeds. Your new password works at the next sign-in. | | |
| UAT-005 | Use Forgot Password for your designated developer account. Read the actual email in your test inbox. Try an invalid/expired code, then the valid code and a new password. | Only valid recovery changes the password. Sign-in shows a single dismissible success banner at the top and no duplicate under the logo. The authenticator is still required. | | |
| UAT-006 | Open Create Admin and cancel. Repeat using a designated test inbox, save once, then open the actual invitation and complete sign-in. Ask Admin/Trainer to check that they cannot create Admins. | Cancel creates nothing. One Admin account and intended invitation are created. Recipient can complete real sign-in. Other roles cannot create Admins. | | |
| UAT-007 | Open the test Trainer profile. Check that only the current address and pencil appear. Use the pencil to send a code, cancel the request and confirm the address is available again. Start another change, then enter the email-change code privately supplied by the Trainer. Keep the Trainer signed out. | One code goes to the new inbox after confirmation. Old login remains until verified. The manager stays signed in and the Trainer signs in with the new address. Never request an authenticator or password-reset code. | | |
| UAT-008 | Correct a pending address using a second designated inbox. Check old and new notices as Trainer. Have the organiser simulate a lost response. | Old codes fail. One new delivery follows the saved correction within send limits. Notices contain no controls. Unresolved work blocks replacement and a result check sends nothing. | | |
| UAT-009 | Open My Profile, then a test Trainer profile. Check the shared field order and which fields can be edited. In both themes open the birthday picker and choose a different day. Check enabled days have plain numbers, selected days stand out and keyboard focus stays visible. | The heading label changes from Profile to Trainer. Both start with Name, Mobile Number, Email, Birthday, Gender and Role. Owner contact details use the shared Edit/Save/Cancel form and persist after reload. Login email stays read-only in that form; its separate verification flow keeps the existing identity and old email until a valid code is confirmed. Permitted Trainer details preserve identity and old signatures. | | |

## Clients, Trainers and package setup

On a small phone, submit a partly completed client form with the keyboard visible. Check that the first error and the emergency contact fields can scroll above Create. Start without a package and check that the progress indicator shows one step. Add a package, reach Review and edit availability so nobody matches. Return to availability, choose a valid slot and save once. Repeat for Add Package on an existing client.

On a tablet with a keyboard, open the navigation drawer and cycle focus in both directions. Close it with Escape. Check that an inline profile edit keeps focus away from unrelated controls. Open a health form, select and clear a printed answer on the first tap each time, then tab through the form and check that every focused answer is visible above the footer.

- [ ] Pair an Owner with a Trainer allowed to add clients. The Trainer creates a client without a package and another with a package. Verify one **New client** inbox entry for each on the Owner account. Check the foreground banner and, with Owner alerts enabled, the generic alert on an opted-in locked device. The pending client gets no welcome email.
- [ ] Check both time fields on a phone, portrait and landscape iPad, and desktop. Tap away from the clock icon. With both parties free from 09:00 to 12:00, select a 60-minute session at 10:15. Check 11:15 as the end. Try 11:01 as the start and verify it cannot continue. Verify that Back preserves a valid choice and a booking made by another user before confirmation prevents a conflicting purchase.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-010 | Add an individual client. Try blank required fields and invalid details. Use Back/Edit, then confirm valid details. Enter a three-hour availability window. Preview the default, then change the session length to 45 minutes and review again. | Required fields are checked. Back/Edit keeps entered details. Only final confirmation creates the client, purchase and reviewed sessions, once. The first preview shows a one-hour booking. The second shows 45 minutes inside the shared window, and the saved bookings retain those times after reload. | | |
| UAT-011 | Add a couple with different details. Switch people in General Information, edit the second person, switch back and save. | Edit opens on the selected person. Each keeps their own name, gender, birthday and contacts. Both names stay in the header. Package information stays shared. | | |
| UAT-012 | Browse/search clients and Trainers. Filter active records. Open a profile and refresh. | Lists and profiles agree. Missing information is not made up. Inactive Trainers are not offered as eligible replacements. | | |
| UAT-014 | Edit client contact details and remarks. Cancel once, then repeat and save. | Cancel leaves saved values unchanged. Save changes only the intended details; the people remain the same. | | |
| UAT-015 | Create a Trainer using a designated test inbox. Try missing required fields and an existing email before valid details. Open the actual invitation and complete the new Trainer sign-in. | Invalid entries leave no usable partial account. One valid Trainer account/invitation is created. Required password/authenticator setup works; the invitation explains the temporary password, Microsoft Authenticator manual setup key, 6-digit code and optional iPhone/Android home-screen installation. Use the same sign-in entry after signing out. Use that same entry for daily verification; qualifications remain optional. Repeat without hours. The confirmation and notices to the Owner and Trainer say Pending. The Trainer stays Pending until first sign-in and the first saved availability slot. | | |
| UAT-016 | Change a test Trainer’s rates. Ask Admin to check restricted financial pages and the Trainer to check their own rates. | An Admin without Danger Zone permissions cannot see financial information. Trainer sees only their permitted own information. | | |
| UAT-018 | Create a Trainer as Owner, then compare with an Admin-created Trainer. Toggle one control at a time and reload. | All four controls start on for Owner creation. Admin creation starts with Manage Health Forms on. Adjacent permissions stay unchanged. | | |
| UAT-019 | Create/edit a package template. Try 0, 366 and a decimal session count. Check 12/24/36 sessions. Deactivate/reactivate the template. | Invalid counts are rejected. Standard validity is 90/180/270 days, counting the start date. Inactive templates cannot be bought; existing purchases keep their terms. | | |
| UAT-020 | Add a package to an existing client. Try today/past dates, then a future date overlapping another purchase with a different Trainer and non-conflicting sessions. Cancel, then save and reload. Repeat during signup. For 90 days, choose Monday 23/11/2026 under Available from and a Wednesday slot, or equivalent future dates. Check Back, Review, the first booking, email and a later postponement. | Back keeps Monday. Validity starts Wednesday 25/11/2026 and ends 22/02/2027 in this example, even after postponement. A matching Monday slot starts on the chosen Monday. Today and earlier dates are rejected. Cancel creates nothing. Overlapping validity is allowed; actual booking conflicts are rejected. Purchases retain separate Trainers, schedules, credits and expiry. | | |
| UAT-021 | Use developer-environment purchases prepared just before and on their Singapore activation dates. Refresh twice. Repeat with an inactive client or purchase. | An eligible purchase starts once on the correct Singapore date. Inactive records do not start. Previous credits, signatures and history stay unchanged. | | |

## Health notes and assessments

**Client and package permissions.** Use separate Admin and Trainer sessions and change their permissions one at a time. Apply [the four combinations](../business-rules.md#br-038) to an eligible client. When only Add and Edit Clients is on, create a Pending client and confirm **Add package now** is absent. With both on, create a client with a first package. With only Manage Client Packages on, add a package to an existing eligible client. With both off, verify permitted details remain readable. Revoke package access during a review. Confirm no change, duplicate booking or approval request after a stale Save and refresh.

With **Change Package Trainer** off, reactivate an eligible purchase and confirm the assigned Trainer is unchanged. Reassign Trainer stays hidden. Enable only Change Package Trainer and transfer an eligible active purchase. Verify that no purchase lifecycle action appears. Change the Trainer on one session under **Manage Sessions and Schedules** and verify the package assignment is unchanged.

Check **Manage Health Forms** separately from **Add and Edit Clients**. With form access on, import a PDF containing blanks, confirm the replacement and reopen the Draft. With form access off, open the same client again. Saved answers remain readable. Edit, Resume Draft, Complete, Import and Export are absent and no PDF is prepared. Try a previously open form after revocation. A stale save must fail without changing the record.


- [ ] Try Complete with an invalid answer. Correct it, then check that the confirmation names the right form and person. Cancel and check that your entries remain. Confirm twice quickly. Only Confirm should spin, with the worksheet still behind it. Check for one saved result, one banner and focus on the updated card. Save as Draft should skip the confirmation.
- [ ] Open all 11 forms. Check the original page layouts, current controls and DD/MM/YYYY dates on their printed lines. Pan the page on a narrow screen, reach both edges, save a draft and reopen it. Check that a completed record is read-only and the two people in a couple retain separate answers.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-022 | Tap the second partner’s pending reminder. Switch people in Health & Assessments and save different answers. Export and reimport a test form for one partner. Return to Overview. | The dropdown follows the selection across sections. Each person keeps 11 independent forms, counts and answers. Only the selected person receives the imported draft. | | |
| UAT-024 | Save a partially answered form as a draft. Reopen it, finish it and select Complete, then Confirm. | Its progress bar reflects only this form. The draft does not count. The completed record shows Completed and clears the corresponding outstanding requirement when it is the last form. | | |
| UAT-025 | Try zero, checked/unchecked choices, invalid answers and overlong text. Try completing an empty form and the prepared all-unchecked hurdle checklist. | Zero is retained. Unchecked answers stay unchecked. Invalid answers are rejected. Empty completion is rejected except the specifically saved hurdle checklist. | | |
| UAT-026 | Open a completed assessment, choose Edit and change an answer. Cancel once. Repeat and choose Complete, then Confirm. | Cancel keeps the earlier values. Completing updates the answer and assessment date together. There is no draft, history or reassessment action on a completed record. | | |
| UAT-027 | Try editing an inactive client’s forms/notes. Inspect the organiser’s older assessment record. | Inactive records are read-only. Older answers are retained without invented questions or automatic replacement. | | |

## Sessions and schedules

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-028 | Open Calendar with no filter. Choose a date, collapse the filter and switch between Weekly and Monthly. Open a session and go Back. | Weekly starts today and covers seven days. Selecting a date shows one range label. Monthly shows one month and year with a Monday start and count badges. No duplicate filter count. Back restores the selected calendar. | | |
| UAT-030 | Schedule an Open session. Compare its session record, package and used credits before and after. | The same session gains an allowed date/time and position. Its package and used credits do not change; no duplicate session appears. | | |
| UAT-031 | Edit one unfinished booking outside Trainer availability and package validity. Correct a past booking. Try a client or Trainer collision including a completed session, invalid duration and an inactive Trainer. Schedule an Open slot in the past and then in the future. | Owner and authorized Admin corrections preserve package dates, terms and credits. Conflicting or invalid edits make no changes. An Open slot requires a strictly future time. Trainer requests also require a future time. Check the Admin’s Manage Sessions and Schedules permission. | | |
| UAT-032 | Preview and confirm postponement. Try the same action on a started or completed session. | An eligible session becomes Open without a date/time or session number. Other bookings stay in place. Started/completed sessions cannot be postponed. | | |
| UAT-033 | Open a future session as a Trainer with Manage Schedules off. Have the Owner enable it and reopen the same session. Change its time and save. | Edit and Postpone are absent while blocked. Once allowed, the booking changes once and no approval request appears. | | |
| UAT-034 | Change a future booking to a different Trainer. Try an overlapping booking and a valid replacement. | A conflict leaves the original booking unchanged. A valid change saves directly and updates both Trainers’ views. | | |
| UAT-036 | Work with the designated test Trainer. Cancel A’s pending request as A. Try as B and after a decision. In two browsers, cancel and decide at nearly the same time. | Only the requesting Trainer can cancel a pending request. Only one competing action succeeds; the change and notices are not duplicated. | | |
| UAT-037 | In Client A’s General Information, check the first five fields match My Profile. Check Gym membership, client start date, emergency contact and trainers, with each trainer on a separate line. Switch between partners on a couple profile. In Package, use Reassign Trainer to the right of the chosen package’s Trainer name and reassign it to C. Try an unavailable replacement first. Compare every other package and past sessions. | Gym membership shows only Yes or No. Both partners share that value. Invalid replacement changes nothing. Only the selected package and its eligible future sessions change Trainer. Other packages, times, terms and completed/started/cancelled history stay unchanged. General Details lists the associated Trainers. | | |
| UAT-038 | Work with the designated test Trainer. Manually move a future booking. Change its fixed weekday and times on the client profile. Check Cancel and Save on phone, tablet browser in both orientations and desktop. Verify the enabled and disabled schedule controls. Inspect a separately scheduled additional purchase. | Every eligible upcoming booking follows the new weekday and times, including the manually moved booking. IDs and Trainers stay the same. Separate purchase schedules remain unchanged. Blocked staff have no schedule editor. | | |
| UAT-039 | With assistance: Use the prepared older schedules: one with a clear weekly match and one with an unclear match. Inspect the booking’s start/end times. | Clear matches work. Unclear matches or conflicts reject the entire change. Duration follows the displayed start/end times. | | |
| UAT-040 | After reassignment, compare the original Trainer, current Trainer and Trainer who completed the session. Check the booking alert has no Undo. | Changing assignment does not rewrite who originally owned or performed the session. Unknown historical attribution stays unknown; the manager recording completion is not made the performer. | | |

## Exercise plans, outcomes and completion

**Compare the session page and the exported PDF in UAT-046 to UAT-048.** With the summary selected and no custom summary, inspect both copies before signing, after only the client signs and after the Trainer completes the session. “Planned exercises” changes to “Exercises completed” only on completion. Repeat with an empty plan. Check that Late / no-show omits the duration and plan, and that correcting attendance restores completed wording. Save a client summary on a separate test session and confirm that both copies keep that text through sign-off. Check that neither includes Personal Notes.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-041 | Compare the exercise picker with the active Exercise Library entries. Create a plan using library and custom exercises. Reorder, edit and remove an item, then save. Remove all remaining exercises, cancel the confirmation, then save again and confirm. Reopen the session. | The picker offers every active library exercise. Saved order and details are correct. Prior results and recording history are retained. Cancelling keeps the saved plan. Confirming clears it and restores Start Plan without completing the session or using credit. On a read-only empty plan, check for a zero count and one empty message. | | |
| UAT-042 | On a phone, open Previous Plan beside the Exercise Plan heading. Inspect the preview, cancel, then repeat and confirm. Compare source and target recordings. Clear the source plan and preview again from the later session. | Cancel changes nothing. Confirm copies the latest eligible nonempty earlier-date plan. Open, same-day and cleared plans are skipped. Recordings stay with the original session. | | |
| UAT-043 | Try Copy Previous Plan with no earlier eligible plan, then with only a same-day plan. | No unsuitable plan is offered and the current plan is not replaced. | | |
| UAT-044 | Edit Personal Notes. Save the staff comment and reload a session with existing measurements. Check the client summary and PDF. | Only the staff comment is editable here. The client summary excludes it. Results, signatures, used credits, completion and approved pay stay unchanged. | | |
| UAT-045 | Save comments on a session without recorded results but with exercise-plan targets. Refresh and inspect progress. Compare a signed attended session with a no-show. | Empty results stay empty. Progress uses signed attended results from the selected purchase; no-shows and plan targets are not shown as actual results. | | |
| UAT-046 | Save a client summary. Try blank/overlong text, then replace with valid text. | Valid summary saves separately and previous text remains in history. Results, credits and delivery status do not change. | | |
| UAT-047 | Check the separate Client and Trainer rows before the scheduled Singapore start, at the start, and on a later date. Verify the lock hint disappears at the start. Save the client name/ink first. As the assigned Trainer, draw ink and cancel once. Reopen Trainer Sign, draw ink and select Complete Session once. Try missing name/ink and future/Open/cancelled sessions. | Signing opens at the scheduled start with no late cutoff. Owner/Admin cannot sign as Trainer. No separate completion entry appears. Cancel saves no Trainer signature or debit. Complete Session saves both atomically and uses one credit without another prompt. Each eye has a green tick and opens only that signer’s read-only evidence. The overview shows Completed. Invalid attempts use no credit. | | |
| UAT-048 | As the assigned Trainer, choose late/no-show in Trainer Sign, sign and select Complete Session. Edit and save Personal Notes, reload and check Completed and No-show. Review the automatic client summary with a planned exercise and no manually saved summary. Have the authorized sharer inspect the PDF. Open the trainer eye, check the reason and timestamp, then use Correct in the client row. Cancel once, reopen and save the client signature. Try changing it back to no-show. | No second trainer signature or completion prompt appears. Only Completed remains. The original trainer eye shows unchanged ink and time, the original reason and correction time. The client eye shows only client evidence. One credit is used overall. Saved comments and existing results survive correction and fresh sign-in. Both acknowledgement records remain in history. The no-show summary and PDF omit duration and planned exercises. The corrected preview and PDF reflect attendance. Saved custom text survives either state. Where mail is enabled, verify one balance receipt and one correction receipt explaining there was no additional debit. The reverse correction is blocked. | | |
| UAT-049 | Complete a session leaving two credits. Repeat with two sessions purchased and one left, then one purchased and none left. Refresh, correct a no-show and test another usable purchase. | One reminder per eligible package reaches the package Trainer and authorized staff. Creation and correction add none. Another usable purchase suppresses the follow-up. | | |
| UAT-050 | Open a completed/cancelled cover session and inactive client/package. Try changing results, summary, completion, schedule and recording. | Permitted history is visible, but restricted changes are blocked. Cover-session access does not expose the whole client profile or progress. | | |
| UAT-051 | Open Export Summary with three saved clips. Select the summary and all videos. Deselect one during preparation. Cancel the picker, then retry. Test an unavailable clip, an unsupported combination and an empty selection. | The dialog opens immediately. Download PDF contains captions. Share files offers one PDF and exactly the selected playable files in one picker. An empty selection disables export. Failure names the step and preserves choices. Cancellation stays silent. Record preparation time and verify real receipt separately. | | |

## Client, Trainer and purchase lifecycle

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-052 | Deactivate a test client with active and separately inactive purchases. Sign in as the assigned Trainer. | Client and affected purchases become inactive. Editing is blocked. Sessions, credits and history are retained. | | |
| UAT-053 | Reactivate that client after reviewing the schedule. Inspect separately inactive purchases and prepared older purchases with unclear history. | Only purchases disabled by that client action reactivate. Others remain inactive. Expiry/used credits stay the same; deleted sessions do not return. | | |
| UAT-054 | Deactivate one purchase, then review and reactivate it. Check other purchases and completed sessions. | Only that purchase changes. Expiry, used credits and history stay the same. Conflicts prevent reactivation; deactivation has no general Undo. | | |
| UAT-055 | On an inactive purchase, preview and confirm Delete Upcoming Sessions. Include Open, future, completed, cancelled and acknowledged sessions. | Only eligible unfinished Open/future sessions are deleted. Protected sessions and credits remain. Related pending requests are rejected; history remains. | | |
| UAT-056 | Use prepared developer records: Undo deletion within 24 hours with unchanged information and available recordings. Then try expired, changed and missing-recording examples. Open the newest unread deletion notice and immediately choose Undo while marking read moves it off the inbox page. | Eligible Undo restores the original sessions but leaves the purchase inactive. Expired/conflicting cases are rejected without restoring only part of the records. The confirmation stays open during the detail read; loss of access cancels it without submitting. | | |
| UAT-057 | Deactivate a Trainer with future and Open sessions. Try missing replacements, unavailable replacements, then valid replacements for the complete list. | Incomplete/conflicting choices change nothing. Valid confirmation moves all eligible sessions and disables the Trainer’s access. It does not silently change permanent client assignment. | | |
| UAT-058 | Ask the Trainer to try existing and new sign-in after deactivation. Reactivate the test Trainer, then ask them to sign in afresh and inspect assignments. | Old sign-ins stay ended. Fresh sign-in is required. Reassigned sessions are not reclaimed. A separately disabled login is not silently re-enabled. | | |

## Messages, Undo, content and remuneration

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-059 | Filter Messages; mark a message read, then unread. View it as another recipient. Check Dashboard reminders. Open a session ready-for-review notice and follow its session link. | Filters do not mark messages read. Each recipient keeps their own read state. Dashboard shows up to three reminders while the total counts all visible reminders. A session ready-for-review notice offers only its permitted session link, which opens the matching session. | | |
| UAT-060 | Dismiss a renewal reminder. Refresh; check another recipient and another client. | Only the permitted reminder changes. Reading alone does not dismiss it. Unrelated reminders remain unchanged. In All Messages and its popup, the removed reminder shows a grey status beside the read/unread control. | | |
| UAT-061 | Deactivate a package and delete upcoming sessions together. Open its message, undo and reload. Repeat with a conflicting booking. | One message and one Undo restore both the package and every deleted booking. Conflict leaves both unchanged. | | |
| UAT-062 | Postpone and set a new date. Save a recording, outcome and client summary, then open WhatsApp. Complete an eligible session. | Booking alerts and completion remain. The four intermediate actions are quiet. No action here offers Undo. | | |
| UAT-063 | Create/edit content on the developer website. Cancel once, then save. In another browser, try saving an older edit. Ask a Trainer to check the restricted page. | Valid content saves and remains after refresh. Cancel changes nothing; older or unauthorized edits cannot overwrite it. This does not publish a new public website. | | |
| UAT-064 | Filter remuneration by end year, end month and status. Open a cycle, expand trainer groups, open a Trainer and go Back twice. Ask Admin and Trainer to check their own access. | The list retains the filters and shows only dates, status and arrows. Counts of completed sessions and the amount toggle appear inside the cycle. Trainer sees their own records only. An Admin without grants cannot see remuneration or rates. | | |
| UAT-065 | With assistance: Check weekday starts at 06:30, 08:30, 18:00 and 20:30, weekends, no-shows and the 16th-to-15th pay cycle. | Peak rates stop at 08:30 and 20:30; weekends are peak. No-show earns the applicable full rate with no attended minutes. A cycle closes after the 15th; invalid/incomplete future evidence prevents approval. | | |
| UAT-066 | Complete the last eligible session while the cycle is still open. Approve one trainer. Review the remaining group and confirm Approve All. Repeat with a stale review, a duplicate and a lost response. | Counts match expanded rows. Ready appears immediately. Only the Owner can approve. A stale batch writes nothing. Recovery confirms the original approvals once. Later changes appear separately from approved amounts. | | |

## Reports, Exercise Library and recordings

- [ ] Run the [55-second recording check](../runbook.md#recording-save-and-playback-checks). Verify immediate playback from the saved camera without leaving the session.

**Library and package layout check.** On a phone and iPad, view a short name and a long name. The status follows the last visible word or ellipsis within two lines. Edit stays at top right. Select two exercises, cancel, then confirm. Check the inactive filter after reload and reactivate both. Check a previously saved plan and attached media. In Client → Package, check that the plus and bin each occupy a 32 × 32 square, with the bin level with Trainer and the full completion bar underneath. Cancel the deactivation and verify the package is unchanged.


| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-067 | View progress for two purchases. Change exercise, filter and page; go Back. Expand a second chart. | Purchases do not mix. View choices are retained; only one chart is expanded. Unclear older results are not assigned to a purchase by guesswork. | | |
| UAT-068 | Expand a purchase in Progress and then in Past Progress. Verify that Share is the only report action. Refresh, then choose another purchase or change its content. | All recorded exercises are included. The PDF stays matched to the current purchase/content; an older preparation cannot replace it. | | |
| UAT-069 | Use Share to open a mail app or save the PDF to your own test destination if the device offers it. Cancel another share. With assistance, test unsupported file sharing and PDF preparation failure. | Progress has no Email or Download button. Cancellation records no share. Unsupported sharing offers Open PDF. If preparation fails, retry with Share. The app does not claim a message was delivered. | | |
| UAT-070 | Inspect Progress and Past Progress. With assistance, recover a share audit whose confirmation was lost. | Neither section displays sharing history. Verify the audit records the correct purchase and staff member once. Recovery never reopens the share sheet. | | |
| UAT-071 | Compare Active in Exercise Library with the first page of the session picker before typing. Search for a saved name, select it and reopen the plan after saving. As manager add/edit an exercise, try duplicate/reserved name, name over 180 characters and description over 2,000. | Invalid entries are rejected. Trainers see active exercises but cannot edit the catalogue. A blank search with an empty active list keeps Custom Exercise available. An unmatched search has a distinct message. Existing session plans retain their saved names. | | |
| UAT-072 | Attach an allowed image/video. Try empty, unsupported and over-50-MiB files. Save, refresh and open the attachment. Reopen from a fresh sign-in or second permitted device on the developer website. | Allowed JPEG/PNG/WebP/MP4/WebM/MOV within the limit works. Invalid files are rejected, not shown as successfully saved. | | |
| UAT-073 | With assistance: Replace/remove a library attachment. Try opening the old attachment and try as someone without access. Interrupt an upload. Check from a second browser using the developer website; do not manually remove stored files. | Removed or private attachments cannot be newly opened. Interrupted saving can be checked without creating duplicate attachments. | | |
| UAT-074 | On Samsung, iPad and desktop, open Record and check the in-app preview. Try Cancel, deny access, interrupt capture, then record again. Stop manually and test the one-minute automatic stop separately. Verify one automatic save without switching to the native camera. Test Attach with a saved file as well. Play the result from a fresh sign-in or second permitted device. Use separate records for replacement/removal. Try a clip with sound with Include original audio unchecked, then checked; listen to the preview and saved clip. | The deployed app saves and retrieves the correct permitted recording across devices. Converted unchecked clips are silent; checked clips retain original sound if present. An unavailable conversion warns that the original audio is unchanged. Exercise/credit records stay unchanged. Picture, sound and playback are usable; record any delay or failure. | | |
| UAT-075 | Use prepared developer-site recordings that are recent, expired or intentionally unavailable. Try edits after completion/inactivity; with a manager, remove access while a recording loads. Do not change device time or storage settings yourself. | Expired or missing clips cannot be opened. An open preview may finish after ordinary expiry. Closing it prevents reopening. Revoking viewing access closes it immediately. Restricted edits are blocked. Editing or Undo does not extend original expiry. | | |

## Shared rule checks

Run these checks for each applicable role on the developer site. Use only permitted actions and prepared test records. Record each role and screen separately. A blank result means untested.

| Scenario | What to do | Expected result | Result | Remarks |
| --- | --- | --- | --- | --- |
| [Ordinary edit](../business-rules.md#br-067) | Open Edit, change a value and restore it. Then leave. | Save is disabled for unchanged values. Leaving needs no discard prompt. | | |
| [Creation](../business-rules.md#results-and-navigation) | Apply a search and filters. Create a record that sorts onto a later page. Repeat with Cancel. | Success clears destination filters and search, shows the correct page, outlines the row and gives one banner. Cancel preserves the filters. | | |
| [Search](../business-rules.md#search-and-displayed-values) | Search for a permitted two-word name with single and repeated spaces. | Both queries return the same matching record. The displayed name stays unchanged. | | |
| [Confirmation](../business-rules.md#confirmation-and-cancellation) | Switch apps before Confirm. Check Cancel on return, then repeat and confirm once. Include the Owner’s Reactivate Admin flow. | During the return check Confirm pauses and Cancel retains the form. After Confirm, the popup locks with one inline spinner, the background remains still and only one result appears. | | |
| [Edit access](../business-rules.md#access-and-identity) | While an Admin or Trainer reviews a change, have the Owner withdraw only the ordinary editing permission. Confirm from the open review. Repeat with loss of viewing access. | The API refuses the unauthorised edit. Close the obsolete review, refresh and explain once. Loss of viewing access immediately conceals the restricted data. | | |
| [Changed record](../business-rules.md#changed-records) | Submit an older review after another person saves a different field on that record. | The earlier save stands. The obsolete popup closes and one banner explains that the later edit was not saved. Show the latest permitted details. | | |

## Two users editing and interrupted actions

**Review before signing.** Open a session on two devices. Change the plan or summary on one before opening the signature dialog on the other. Confirm the second device shows the changed details for review before a signature can be taken. Try an invalid local entry, correct it and save once.

**Update during recovery.** Interrupt a recording upload response, close the dialog and request the waiting update. Verify the current version retains the original recovery action until its outcome is resolved. Repeat for an Exercise Library upload. Check the saved file appears just once and the app can then update. In a separate run, sign out and confirm the next login cannot resume the previous account’s file.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-076 | Work with the other manager in a separate browser. Both edit the same record; Owner saves first, then Admin saves the older edit. Repeat for client details, plan and schedule. | First save stays. Second user sees a clear message that changes have been made and must review them; no silent overwrite occurs. | | |
| UAT-077 | Keep an unsaved edit open while the other person saves a change. Also begin a Remarks edit while assessment records are still loading. Wait for refresh/loading to finish, then Cancel and reopen. | Your editor remains open and the draft is not silently replaced. Assessment controls becoming ready cannot cancel another editor. Trying to save an outdated edit requires review. Cancel/reopen shows the latest saved information. | | |
| UAT-078 | Ask the assigned Trainer to join you. While Trainer edits, manager reassigns or deactivates the record. Trainer tries Save and Back. | The old edit cannot save after access is lost. Private information does not return through Back or a late response. | | |
| UAT-079 | With assistance: Open confirmation, then leave or sign out while loading is delayed. Open a different confirmation afterwards. | The old dialog does not reopen or confirm the new action. No action saves without its required confirmation. | | |
| UAT-080 | With the organiser, arrange a lost confirmation after a real developer-site save has finished. Repeat for client creation, profile, plan, completion, permission changes and recording and remuneration approval. Watch the original button during recovery. Repeat with all confirmation reads unavailable, then sign in afresh. | The same button stays disabled with an inline spinner while the app checks. The background stays still. No extra button, recovery page or interim success appears. A confirmed result appears once. If all checks fail, one short banner reports uncertainty within ten seconds of the interrupted reply. No duplicate record, credit, approval, message or recording appears. If the organiser cannot confirm the save finished, mark Blocked. | | |
| UAT-081 | With the organiser, arrange a developer-site save failure known to occur before saving. Check, retry if offered and try a quick double-click once. | No partial information remains. A permitted retry produces at most one result without duplicate credits/notices. If the failure point cannot be confirmed, mark Blocked. | | |
| UAT-082 | With assistance: Start saving, then close the editor while its result is unclear. Visit another page and return. Try changing the pending action’s values. | The original action can still be checked. Closing the editor does not cancel a save already sent. New values do not silently replace the unresolved action. | | |
| UAT-083 | With the organiser, let a developer-site save succeed but prevent the updated page from loading. Restore connection and refresh. | The app keeps the successful save status. Refresh shows the saved change without asking you to save it again. | | |
| UAT-084 | Disconnect while editing notes. Reconnect as the same signed-in user. Repeat after signing out or changing accounts. | Only the same sign-in can recover the unsaved draft. Private notes stay hidden while identity is unconfirmed. Another account does not inherit the draft. | | |
| UAT-085 | With assistance: Leave a slow page loading. Sign out and sign in as another user before the old page finishes. | The old user’s information, errors and dialogs do not appear for the new user. | | |
| UAT-086 | During a separately agreed developer AWS interruption/recovery check, revisit a finished save and a save interrupted before completion. Ask the organiser to confirm which occurred; do not stop shared services yourself. | Finished changes survive recovery. Interrupted work leaves no partial change or duplicate when checked/retried. Mark Blocked if the controlled check has not been arranged. | | |

## Calendar and in-app banners

Use a week with an empty day and a day shared by two trainers. Check on a phone in portrait and an iPad in landscape.

| Check | Expected result | Result |
| --- | --- | --- |
| Owner or Admin, Weekly | Seven dates starting today. The total matches all seven rows. Empty dates have a dash and cannot be opened. | |
| Owner or Admin, Monthly | Dates align under Monday through Sunday. Each booked date has a centered dumbbell count below its number. Tap a date and compare the total with the trainer groups. | |
| Trainer, Weekly and Monthly | Weekly lists assigned sessions by date and skips empty dates. Monthly uses the same Monday-first grid and count badges as Owner. Tap a booked date to see only assigned sessions. | |
| Save and validation notices | Timed banners clear after six idle seconds. Hold a tap or mouse click to pause, then release outside the banner. The remaining time resumes. Errors persist. Reduced motion suppresses the slide and countdown. | |

## Devices, navigation and response time

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-087 | Use only the keyboard for menus, fields, date/select/suggestion controls and dialogs. Try required and disabled controls. | Page/section headings have a consistent size and weight hierarchy; action buttons use regular weight across roles. Client/trainer creation entries use Add Client/Add Trainer. Session Overview shows share immediately left of Postpone and one Edit entry, with field changes preserving role permissions. Labels, focus and errors are clear. Check narrow-screen calendar labels, status badges, forms and dialogs for overlapping or clipped text. Menus stay on screen. Disabled controls do nothing; closing a dialog leaves focus in a sensible place. | | |
| UAT-088 | Edit a client, weekly schedule and plan. Sign, record video and share PDF. Scroll long pages and use date/file pickers. | No trapped scrolling, missed taps or hidden Save/Cancel. Drafts are retained. Signature, recording and sharing are usable; note any lag. | | |
| UAT-089 | Start [App diagnostics](../runbook.md#installed-app-return-diagnostics) on iPad. With system rotation enabled, open a draft in the installed Android phone app and iPad Home Screen app. Rotate both ways. If the iPad turns upright, edit the draft in portrait and turn back. Relaunch in portrait with a fresh draft. Open and close the keyboard, switch apps and return, then check Back and Forward. Repeat in a browser tab. | Android requests portrait. On iPad, landscape is preferred. If the device rotates, the draft stays editable without a prompt, including after returning from the background. Check the edited values and focus in landscape. Portrait launch allows input. Daily verification still covers the private draft. Browser tabs work in both orientations. Copy the diagnostic report after the test. | | |
| UAT-090 | Use lists with many records. Change filters/pages, open a profile/session, go Back and refresh. | Counts, sorting and selected views remain correct. Navigation starts collapsed and only one category expands. Missing records do not become invented sessions. | | |
| UAT-091 | On the developer website, time first/repeated page opening, reviews, saving, PDF preparation and recording playback. Try Cancel/Back during a delay. Record device, connection and approximate seconds. | Progress and outcome are clear. No frozen controls or duplicate actions. In Remarks, record any noticeable/disruptive delay even if the action succeeds. | | |
| UAT-092 | Sign out, disconnect and revisit previously opened private pages and recordings. | Private information is not accessible offline after sign-out. Seeing the app’s empty screen does not mean you can access an account. | | |

| UAT-093 | Create a test Admin. Search and filter the directory, open Overview, edit details, and use Back. Cancel deactivation once. In Permissions check all three sections, each information icon, and the four Danger Zone controls. Toggle client editing and health forms separately. Test a stale save, then deactivate and reactivate. | Nine default controls start on. Library and Content and the four Danger Zone controls start off. Hover, keyboard focus or tap reveals help. Moving away or tapping outside dismisses it. Revocation blocks stale saves. Deactivation invalidates previous logins even after reactivation. | | |

## Account delivery and assisted recovery

Use the designated developer accounts and receiving inboxes. The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only. Authorised support recovers the Owner.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| LIVE-01 | Check actual sign-in, authenticator setup, password-recovery email and email-change verification on the developer website. Check a fresh sign-in after each change. | Emails reach the intended test inbox, valid codes work, invalid/expired codes fail and the correct new credentials are required. | | |
| LIVE-02 | Send an approved developer test invitation and ask the recipient to complete setup. Use a prepared expired invitation for the rejection check. | The intended recipient can complete setup once. An expired invitation grants no access. | | |
| SEC-01 | Verify an Admin and Trainer separately. Open Security, cancel, retry with a used Owner code, then confirm with a fresh one. | Cancel and reused codes have no effect. A successful reset signs out the target, queues one security email and requires one replacement entry. | | |
| SEC-02 | Open a newly invited Admin and Trainer before and after initial setup. Tap the shield, reset a registered test account, then check again after replacement setup. | The shield opens a banner. Amber means setup pending and disables Reset. Green confirms registration and enables the arrow button. A successful reset returns to amber until the next setup finishes. | | |
| SEC-03 | Open Sign Out from the profile menu and the daily verification screen in both themes. Cancel each prompt. Repeat from an unsaved edit. | Cancel stays on the left. Sign Out is on the right, white in dark mode and charcoal in light mode. One prompt warns about the unsaved edit. Cancel preserves the session and any draft. | | |
| LIVE-03 | With authorised support, perform the arranged lost-authenticator recovery for your developer test account, then enrol a replacement authenticator and sign in. | Support verifies the correct person; old access ends and a replacement authenticator is required. Other staff gain no reset power. Mark Blocked if not arranged. | | |
| LIVE-04 | With [mail enabled](../deployment/email.md#training-reminders) and designated test inboxes, book a couple for tomorrow. Change their time and covering Trainer before 18:00 SGT. Postpone a separate booking and check both inboxes after several evening ticks. | Each person receives one individually addressed email for the booked session with the new time, date and covering Trainer. No partner details, duplicate or postponed reminder. Check the inbox and delivery record separately. Mark Blocked if mail is disabled. | | |

## New profile and inbox acceptance — pending developer deployment

| Scenario | Expected result | Result | Remarks |
| --- | --- | --- | --- |
| Change Owner name/mobile/birthday/gender, cancel once, then confirm Save and reload. | Cancel changes nothing; confirmed values persist with standardized controls. | | |
| Request a new Owner login email; try an invalid code before the valid code. | Old email remains active until verification; successful verification signs out existing sessions and keeps the same account. | | |
| Create/edit a package with validity47 days, then inspect an existing purchased package. | New catalogue terms show47 days; existing purchased terms/credits remain unchanged. | | |
| Flag an unread message and switch between All, Unread and Read. Open the message and choose Mark as Unread. | Flagging pins without marking it read. The explicit Unread choice persists after closing and refreshing. | | |
| Open a message and inspect the footer, then resize the client and staff profiles. | The popup groups related records separately from actions. Profiles keep visible section headings and field dividers. | | |
| Observe a slow load with normal and reduced-motion preferences. | Transparent mark ripples rightwards; reduced motion is static and assistive status remains meaningful. | | |


### Session cover and creation feedback

Check [cover permissions](../business-rules.md#br-015) with three separate Trainer accounts and a designated test booking. Use test data only.

1. Have package Trainer A hand the booking to B. Compare the icon at the bottom of the name in Sessions, Calendar and Session Overview. Hover on desktop or tap on a touch screen. Dismiss the explanation outside it. The booking stays closed until the row is tapped separately.
2. A can inspect the covered session from the client and the main list without editing it. B opens the temporary read-only profile from the booking. Check forms, notes and progress. Verify no permanent roster entry, new client edit, unrelated booking, PDF transfer or report sharing.
3. Keep B’s profile open on another device. Have B hand the booking to C. B loses temporary access and cannot reopen it using Back or an old message. A gets one linked reassignment update. C receives the assignment. Repeat with another live cover booking for B. That separate grant must survive.
4. On eligible test bookings check completion, Late / No-show and correction against the [recipient matrix](../code-owners/notifications.md#direct-booking-transfer). Verify the package Trainer’s read-only view, private lock screens, and no duplicate self-alert. Check the covering Trainer’s temporary profile closes when the last grant ends.
5. For each creation available to your role, cancel confirmation once. Confirm again and double-tap. Only the disabled Confirm button shows a spinner. The background stays still and the dialog closes directly to a banner and one outlined row on its sorted page. Include a record on page two. Record any intermediate screen as a failure.

### Appearance and message controls

- [ ] Dashboard is directly available above collapsed navigation groups.
- [ ] In the profile-initial popup, switch Light/Dark Mode; refresh and confirm the choice remains. Check forms, menus, tables and dialogs for readable text and focus.
- [ ] Flag an unread message and check that it stays unread. Open and close it, then find it under Read. Choose Mark as Unread in the popup, refresh immediately and verify the message stays under Unread. Check that the list has no bulk read controls.
- [ ] Message footer buttons have matching heights and equal widths within each group; Client/Trainer labels omit View, and related links still open the correct record.

## Authentication and loading presentation

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UI-AUTH-01 | Open login, then the authenticator step. Submit an invalid code and retry with the designated test account. | Logo has no background; headings/labels are centered with muted hints and consistent spacing. Pending verification replaces the card with a full-screen centered ripple. Rejection restores the code field and useful error. | | |
| UI-BODY-01 | Open a remotely loaded page and prepare a report; repeat in an export dialog and with reduced motion. | One small “Lifting the weights...” loader occupies the main body below the unchanged header, or the dialog body. Drafts survive; retries remain available after errors. Reduced motion uses a static mark. Preparation alone never claims the email was sent. | | |

### Transactional email — pending deployed setup

| Check | Expected result | Result | Remarks |
| --- | --- | --- | --- |
| Create a first-time client with a package; repeat for a couple | One combined welcome/trainer/package/validity email per person, with no extra initial-package email and no client app login. A later purchase gets its own package email. | | |
| Receive a session/package update in a designated test inbox | Correct credits and validity; no private notes, videos or other client's email address. | | |

Live SES and physical-device acceptance remain unexecuted. Restricted staff actions must be hidden and blocked.

### Follow-up presentation and notification checks

| Action | Expected result | Result | Remarks |
| --- | --- | --- | --- |
| Open Admin and Trainer permission help, scroll, then tap outside. | The arrow tracks the icon. Dismissing help preserves each checkbox. | | |
| Open an attached clip with a slow connection as an editor, then read-only. | Available until stays in place while the time loads. Only editors see a bin. Record and Attach never flash. | | |
| As Trainer, complete one session, mark a second Late / No-show and correct it. | Owner and Admin see three distinctly titled Messages, foreground banners and corresponding opted-in device alerts. Read each inbox sentence before opening it. Verify the actor, client and attendance change against the same sentence in the popup. The correction names both the old and new attendance. Reopening the receipt adds nothing. Correction preserves one debit. | | |
| Edit Trainer details in both themes, then cancel a navigation prompt. | Surroundings use the selected theme; editor remains readable and the draft/banner stay on cancelled navigation. | | |
| Leave a page with an error banner, then sign out or let the session expire. | Old banners and late page results do not appear on the destination or authenticator screen; uncertain-operation recovery remains available. | | |
| Filter every Messages category, including a postponed session and a renewal. | Records stay on one row, date/time values align beneath their heading, column gaps are consistent, renewal Delete appears only inside the popup, and Until appears before Undo with a gap before the message timestamp. Narrow screens scroll within the list. | | |


## Additional device and configuration checks

These blank cases cover the [product requirements](../business-rules.md#product-requirements). Do not treat them as passed or available in the current deployment.

| Area | Planned check | Result | Remarks |
| --- | --- | --- | --- |
| Authentication | Active use beyond5minutes, tab switching, background return and navigation recovery. Verify the PWA retains its screen for up to30minutes away and returns home after longer absence without invalidating login; daily MFA/180-day behavior only after implementation. | | |
| Client creation | Optional-email warning/no historical backfill; persistent name after step1; Add and Edit Clients permission granted/denied cases. | | |
| Forms | Export and import the 11 forms as Owner where authorized. Check prefill and layout; unchanged filenames and embedded identity; complete/partial/blank/duplicate/wrong-client/wrong-version imports; replacement warning, cleared blanks, renewed Draft status, retained earlier revisions and rejection of voided forms. | | |
| iPad and dates | Landscape preferred. Check editable portrait fallback, draft continuity and both orientations in Safari. Verify custom date, month and year selectors and DD/MM/YYYY presentation. | | |
| Session | PT and client sign-off, missing-signature rejection and agreed amendment behavior. | | |

Additional planned UI checks: buttons use non-bold text across states; monthly calendar top line renders consistently. Results remain blank until implemented and tested.

Planned maintenance case: during a confirmed deployment pause, show a non-ripple loader and clear maintenance message; recover after resumption. Verify connection failures and expired sessions are not falsely labelled maintenance. Not executed.


### Background reads and app return — pending physical acceptance

| Check | Expected result | Result / remarks |
| --- | --- | --- |
| Return within30 minutes with a page/edit open | Same page, tab, scroll and draft; no full-page refresh. | |
| Slow or failed inbox while opening a client page | Client page becomes usable independently; only the inbox reports its loading/error state. | |
| Save an exercise while inbox delivery is slow | Saved detail and Edit become usable after the exercise read completes, before the inbox finishes; later session expiry still retires private data. | |
| Refresh already-loaded content | Content stays visible and interactive; missing resources alone show local shimmer. | |
| Installed-app return after more than30 minutes | Existing Home reset and draft rules apply; unrelated resources do not delay Home. | |
| Session expiry/logout/account change | Private data retires; old requests cannot restore it. Access-token renewal within the login lifetime remains silent. | |

Browser simulation and controlled HTTP receipts do not complete these phone/iPad checks.

### Two Home Screen apps on one physical iPad

Record the iPad model, iPadOS version, test accounts and deployed revision above. Use distinct developer Owner and Trainer accounts. Start with Safari signed out to avoid copying a browser login into either installation. This check requires the actual device.

| Check | Expected result | Result / remarks |
| --- | --- | --- |
| In Safari, open the staff portal with `?install=owner`, then use Share → Add to Home Screen. Repeat from Safari with `?install=trainer`. Keep Open as Web App on if offered. | Record the suggested names **before** editing. Expect OneFitfinity Owner and OneFitfinity Trainer and two launchable icons. If a label is wrong, record the failure before trying a manual name. | |
| Check the Admin link in Safari while signed out. Open the ordinary portal link separately. | The Admin link suggests OneFitfinity Admin. The ordinary signed-out link suggests OneFitfinity Staff. No link signs anyone in. | |
| Open the first icon and sign in as Owner. Open the second and sign in as Trainer. Switch between them, close both and relaunch in reverse order within the session lifetime. | Check the account and avatar every time. The Owner can manage staff. The Trainer sees assigned clients and can sign only assigned sessions. Neither copy inherits the other account's access. | |
| With device alerts configured, trigger a message private to each test account. Open each notification from the lock screen. | Each alert opens the correct inbox after any required verification. Check for crossed banners, messages or cached records. Mark blocked if alerts are unavailable. | |
| Sign out of the Trainer copy. Reopen both, then repeat in the other direction after signing back in. | Only the selected copy signs out. If iPadOS shares sessions or combines the icons, record the result and use Safari for one account and an installed copy for the other. | |

### Field validation and interrupted actions

Use synthetic records and repeat the relevant steps on phone, iPad and desktop. Record the device, input, expected result and observed result for each check.

- [ ] Paste a blank name, an invalid email, a malformed phone number, a future birthday and 29 February in a non-leap year. Correct the field without losing the other entries. Accept an optional blank client email.
- [ ] Enter a couple whose names fit individually but exceed 400 characters together. Shorten one name and continue. Interrupt one partner’s form save, switch people and confirm that the other person has a separate draft and PDF history.
- [ ] Reject overlapping Trainer windows, an end before the start, invalid times and non-numeric measurements. Accept adjacent shifts, zero where permitted, and free-text plan targets.
- [ ] Paste a tab between words in a search field. Verify both words remain searchable. Reverse a date range, then correct it and check the result list.
- [ ] Interrupt the reply after a submitted change. Confirm only the original button spins, the background stays still and a single short banner appears if checks time out. Reopen the record and confirm a single saved change.
- [ ] Return through an older Account bookmark. Verify the same Profile opens as from the avatar. Check that an ordinary update check leaves the current view in place.

### Shared mobile controls — pending device acceptance

| Check | Expected result | Result / remarks |
| --- | --- | --- |
| Birthday entry | Enter 26101990 and then 26 10 1990. Both display 26/10/1990. The form rejects invalid dates. | |
| Open date or dropdown after typing | Previous keyboard closes; one app picker appears inside the available viewport. | |
| Reopen month/year or a long option list | Selected option is in view; only the menu scrolls, with page position retained. | |
| Phone/iPad keyboard, scrolling and rotation | Popup stays within the visual viewport; touch cancellation does not select or reopen it. | |
| Edit login email | Equal-width current/new inputs,44px arrow aligned with Cancel at the original Change Email position. No tick for pending/uncertain requests; completed verification shows the in-field tick without delaying sign-out. | |

Record hierarchy acceptance: visit each available client/trainer profile tab and Session Overview, Exercise Plan, Personal Notes, Client-Facing Summary and Acknowledgement. Section headings should be20px, body/values and empty records16px, labels14px; inspect phone/iPad wrapping and confirm empty messages never resemble headings. Physical results remain unrecorded.

General Information UI check: enter permitted Owner, Admin and Trainer general edit; verify the login email is grey and disabled. Owner actions use top-right Cancel/Save matching the exercise planner. Cancel leaves the record unchanged; separate email verification remains available outside general edit. Result/remarks: __________.

Action sizing check: compare available Add/Edit/Save/Cancel/Reassign/Deactivate controls across record tabs, exercise library and remuneration. Expect32px action height,13px regular text, equal widths within each semantic group and6px corners; Edit stays natural-width. Icons are32px, while field-aligned controls and single-line inputs remain44px. Short labels remain readable and action groups wrap on phone/tablet. Result/remarks: __________.


Recording acceptance remains unexecuted: check [automatic save and reopened playback](../runbook.md#recording-save-and-playback-checks) on the physical device. Confirm successful preparation saves once, reopened Play renders video, failed conversion requires explicit original-file consent, and a lost save response recovers without a second upload. Record device/browser and visible result; no trace-export control should remain.

**Recording recovery on a device.** Keep the metadata indicator visible during a slow read. After a read or preparation failure, the same Save Video action retries preparation when there is no usable file. If the original can be saved, the warning must say it includes any audio and has no applied captions or later conversion. Verify that only an explicit Save Video uploads it. Cancel and select the clip again to try processing again. A lost save reply must never cause an automatic upload. Check native camera return separately.


### Responsive navigation and message list — pending device acceptance

| Check | Expected | Result / remarks |
| --- | --- | --- |
| iPad landscape and desktop: collapse and reopen navigation | Full-height narrow rail with centered chevron; page and draft remain mounted; preference survives reload | |
| Messages with sidebar open and collapsed, including long titles/statuses | Message / Date & Time / Status fit without horizontal scrolling; extra width primarily expands the Message column | |
| Open message from title, date, status or row whitespace | One detail opens; read styling updates; selection checkbox does not open it | |
| Session booking changes | Open the message and verify there is no Undo. | |
| Client/Trainer/Session list rows, including assigned clients and client history where permitted | Tapping name/date/row whitespace opens the same authorized record once; View works by keyboard; embedded actions do not also navigate | |


### Package controls and daily MFA where enabled

| Action | Expected | Result | Remarks |
| --- | --- | --- | --- |
| Open permitted client/trainer creation on phone and iPad; inspect required labels and empty fields. | Asterisk beside each required label; no separate Required line. Existing required/invalid highlighting remains. Phone country code and number stay usable. | | |
| Open a client with overlapping packages; expand each card in turn. | Name, status and DD/MM/YYYY date range remain visible. Only one card expands. Trainer pencil sits beside its value; details, progress and permitted actions retain their correct purchase scope. | | |
| Inspect session overview, client/trainer records and profile email controls. | Consistent heading/body hierarchy and slash-separated dates; email pencil beside its value, equal-width old/new fields and existing verification controls. | | |
| Complete sign-in with one Microsoft Authenticator entry on an explicitly enabled test target; reach the daily deadline with an unsaved edit. | Copy cue only after successful copy; daily gate conceals protected content, server rejects protected operations, wrong code stays locked, correct code restores eligible workspace without replaying saves. Existing30-minute Home-return rule still applies. | | |
| With two purchases assigned to different trainers, reload after the new start date, old end date and one purchase’s deactivation. | Each purchase retains its trainer and credits; no automatic package/default promotion. Coaching access follows a started active assigned purchase with credits; historical visibility does not grant editing/signing authority. | | |

### Offline presentation and navigation recovery — execution pending

Open the installed app offline after a successful installation. Keep it visible on Checking your connection. Confirm slow retries while offline, immediate recovery when the browser announces connectivity and no background loop while hidden. Also check a failed policy or account read while Wi-Fi still appears connected. Entry recovery should stop after sign-in or an authenticated screen appears.

Using synthetic records, interrupt a read while a page and draft are already visible. Confirm the page remains usable with no refresh overlay, spinner or flash. Unavailable content alone shimmers; loaded content stays visible. Confirm the cloud immediately right of Home splits into two halves and rejoins continuously, with no change on navigation. Beside it, “Looks like you might be offline...” uses smaller text in the same grey colour; on phone widths it wraps without covering header controls. Returning online alone must not trigger reconnect polling. Navigate to recover: after confirmed server recovery, the green check appears for two seconds and fades. Interrupt that confirmation with another outage and verify the offline cloud returns. Repeat with reduced motion.

Confirm no Retry/Try Again buttons or inline operational error panels remain. A failed or unconfirmed action shows one short sentence in the shared banner, including inside dialogs; field validation remains by the field. Retain drafts and normal Save/Confirm controls, and confirm a recovered original save produces one persisted effect. Account changes and expiry must retire private content. These are unexecuted device/developer acceptance checks, not a claim of acceptance.

Verify the profile popup remains readable at phone/iPad widths while offline. In a long dialog, trigger an action failure and verify the banner is readable while all dialog actions remain tappable; scroll the body and confirm the header/actions do not overlap its controls. Record device/browser and results in a separate completed worksheet.


### Display and interaction checks

| Check | Expected result | Result / remarks |
| --- | --- | --- |
| Phone/iPad/desktop layouts and expanded selectors | No clipped controls or horizontal page overflow; compact Edit/pencils remain distinct from equal-width form actions. | |
| Session acknowledgement | The overview shows Completed and, where applicable, No-show. Acknowledgement keeps the signing actions and eligibility hint without duplicate status labels; existing signing permissions remain enforced. | |
| Missing resource and original-save recovery | Section labels remain visible with value shimmers; recovery feedback uses the banner and Save continues only the retained original request. | |
| Assessment entry | Responsive fields retain all paper identities, original PDF access, separated dates and zero-valued answers after Save/reopen. | |


Control check — check the email pencil beside the value and disabled email during general profile edit; full-width Sign In/Verify; separate Client and Trainer signing rows, a start-time hint before eligibility and an eye with a green tick after signing; circled password information inside the new-password field, keyboard-operable without submitting.


Banner layout follow-up (not executed on a physical device): check an authentication error at full viewport width; a signed-in action banner aligned to the full main area with navigation expanded and collapsed; phone full width; and daily unlock with a retained hidden workspace. Text and dismiss control must remain visible and tappable. Record actual device/browser/source and outcome.

Compact-action check — on phone and iPad, compare the 22 reviewed groups, including disabled/saving controls, Record/Attach labels and confirmation popups. Ordinary actions are32px high; Edit stays compact; group widths are equal and stable. Sign In/Verify fill the form width, and signing splits the row equally, both32px high. Email arrow matches its44px field. Back/Continue and Discard Changes fit on one line. Check page/popup containment and actual taps; desktop follows iPad. Result/remarks: __________.

## Structure-first loading and installed-app updates

| Check | Expected result | Result | Remarks |
| --- | --- | --- | --- |
| Open an authorized profile, session and each available tab on a slow connection | The actual headings, labels, grids and controls remain visible. Each unavailable value has one correctly positioned shimmer; unknown status has no semantic colour. Loaded values remain visible during background refresh. | | |
| Check the avatar menu, then return to the app when an update is available and the hourly check is due | The menu has no update command. A download shows file progress in the connection slot, then Reload. The screen stays usable. | | |
| Tap Reload during an edit or recording, then try with a second app window open | One tap preserves the draft and waits for the task to finish. With one window the update starts automatically once safe. With two windows, close the other window and tap Reload again. Verify session recovery and prepared views. | | |
| Start with a waiting update, then start again with a newly published update | Each release applies under the loader before verification. After verification, open Clients and Messages without first-view shimmers. | | |
| Leave a single window in the background until daily verification is due and a new release is available | On return, private content stays hidden. The update applies before the code prompt. Switch to Authenticator and back. The same prompt remains, with no second reload. | | |
| Return to the installed iPad app after a long absence, update, enter partial Add Trainer details, then tap × and Leave | Return to the prior screen with no new Trainer. A valid login survives access renewal. Check App Diagnostics for draft discard, refresh, expiry or sign-out. | | |
| Repeat with an unsaved edit or recording | Verify on the current version. Confirm the draft or recording is intact before finishing the task and using Reload. | | |
| Open exercise video on phone and iPad, including errors | Record and Attach each fill half the row at the agreed action height; both remain reachable without divider clipping. | | |
| Open Messages on phone | Timestamp and SGT stay together on the next line; status sits bottom right. | | |


## Private caching and quiet revalidation (unexecuted worksheet)

| Check | Expected result | Result | Remarks |
| --- | --- | --- | --- |
| Sign in, open your profile, return Home, then reopen it | Dashboard waits for the authorized initial groups and complete first-page records. Open their profiles/tabs immediately: no transient shimmer, blank values or repeat display-data reads. Revisit them with the same result. Account and MFA requirements remain enforced. | | |
| Visit an available list's next page and return to it; open a permitted profile tab/history twice | First visit loads its exact scoped query; a fresh revisit reuses it. Search, filters, page and selected IDs never exchange data. | | |
| Open a direct record URL in a new app instance | The requested record loads without waiting for unrelated Dashboard groups. Subsequent Dashboard entry prepares its complete working set. | | |
| Interrupt initial preparation, then retry | Dashboard is not published with incomplete groups; retry completes without an endless loader. | | |
| Make a permitted edit, then revisit its list and detail | The confirmed result or revalidated affected data appears; unrelated cached pages remain reusable. An uncertain save checks its original receipt, without automatically submitting another write. | | |
| Leave the app hidden/offline, then return; cross the daily MFA deadline | No repeated background polling or automatic full reload. Actual page structure stays mounted; required MFA blocks private interaction until verified. | | |
| Withdraw access or switch accounts while a read is pending | Old/denied values and disallowed editors cannot reappear. Same-session transient failures retain permitted drafts. | | |


### Subsequent session-page preparation

| Check | Expected | Result | Remarks |
| --- | --- | --- | --- |
| Open Next on an authorized session list, allow detail preparation to finish, then open each session and revisit it. | All prepared session sections appear immediately; no repeat detail GET solely from reopening, shimmer or document reload. A first open during preparation joins the existing request. | | |
| Switch away during page preparation, return, and exercise session expiry or sign-out. | No new background work starts while hidden; visible work resumes within the existing request limit. Retired account/session work cannot appear. | | |


### Pending value and retained history checks

Use only pages/actions permitted to this role; record actual device results separately.

| Check | Expected outcome | Result | Remarks |
| --- | --- | --- | --- |
| Open an uncached permitted form while its review is delayed or unavailable | Actual input, dropdown and date-field outlines remain in place, disabled with no fabricated value. One shimmer sits inside each missing value; dropdown arrows remain visible. | | |
| Reopen a previously fetched permitted history page, including an empty page | Cached rows or the known empty result appear immediately. Ordinary background read failure preserves them; lost access clears protected data. | | |
| Interrupt a cold list read | One real placeholder row remains with its labels/controls; no additional generic waiting shimmer replaces or precedes it. | | |


### Installed-app return diagnostics

Follow [the return diagnostic procedure](../runbook.md#installed-app-return-diagnostics) on the recorded device/browser version. Enable recording, switch away and back, reopen the panel, copy the evidence, then Stop and clear. Record whether the page ID changed and whether Chrome reports discard; do not infer a physical-device fix from this diagnostic alone.

| Check | Result | Notes |
| --- | --- | --- |
| Report remains available after return/restart; no private account data in report | | |
| Stop and clear removes retained evidence | | |
| Weightlifting mark reveals colour left to right, or stays static with reduced motion | | |

## Independent actions and delayed responses

Use designated test accounts with the required permissions. Arrange interruptions with the organiser. Leave results blank until tested.

| Concurrent action | Expected outcome | Result |
| --- | --- | --- |
| Open Approve All while Trainer details are still arriving. Try the background, then cancel and hide the amounts. | Confirmation opens immediately. No background control acts. Confirm stays unavailable until the current amounts arrive. A late response cannot reveal hidden amounts. | |
| Approve the ready Trainers. Have a second user make another Trainer ready in the same cycle. | The next eligible row makes approval available again. Previously approved entries stay approved. | |
| Save a profile, rate or permission while another session edits the same field. | Review the current and proposed values before deciding. Cancel keeps the other session’s changes. | |
| Open a client with more than 2,000 progress points, then share one purchase. Interrupt the history save after Share opens and revisit that purchase. | Home loads, the complete chart and report agree, and confirming the audit leaves the device share sheet closed. | |
