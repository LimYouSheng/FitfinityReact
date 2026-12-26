# Admin — Developer AWS acceptance worksheet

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

**Popup drafts.** Repeat the [Owner popup checks](owner.md#owner-and-trainer-walkthrough) for the actions this account can access. Include Trainer deactivation with replacement choices and client reactivation when permitted.

**Navigation check.** Operations lists Sessions, Clients and Trainers. System lists Profile and Messages. Management starts with Packages, followed by Exercise Library and Content Management. Admin management stays hidden. Remuneration appears only with Manage Remuneration. Start with all Danger Zone permissions off.

## Sign-in and account access

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-001 | Open Sign in in a browser. Check Install OneFitfinity under Forgot password? and dismiss the offer or instructions. Check that an installed window hides Install. Sign in. Refresh the page. Sign out, then press Back. | You see only your permitted information. Private pages do not return after sign-out. | | |
| UAT-002 | Try a wrong password, wrong code and expired code. Then sign in correctly. | Clear errors appear. Correct details let you sign in; another person’s information never appears. | | |
| UAT-003 | Use your designated developer AWS account. Complete password and authenticator setup using your authenticator app. Try fewer than 15 characters, a space, then a valid 15–128-character password. | Invalid passwords are rejected. A valid password works. Authenticator setup cannot be skipped. | | |
| UAT-004 | Change your password: try the wrong current password, mismatched confirmation, then correct details. Sign in again. | Only the valid change succeeds. Your new password works at the next sign-in. | | |
| UAT-005 | Use Forgot Password for your designated developer account. Read the actual email in your test inbox. Try an invalid/expired code, then the valid code and a new password. | Only valid recovery changes the password. Sign-in shows a single dismissible success banner at the top and no duplicate under the logo. The authenticator is still required. | | |
| UAT-005a | In My Profile, compare Mobile Number, Birthday and Gender with the details saved by the Owner. Check Role shows Admin. Use the email pencil with a designated second inbox. Reload while verification is pending, enter an incorrect code, then the correct code. Sign in with the new address. | The original address stays active until verification. A wrong code leaves the address unchanged. Success signs you out. The new login opens the same Admin account with the same permissions. | | |
| UAT-006 | Look for Create Admin and try its test link supplied by the organiser. Do not use an Owner account. | Create Admin is unavailable or denied. No Admin account is created. | | |
| UAT-007 | Open the test Trainer profile. Confirm a new email, then enter the email-change code privately supplied by the Trainer. Keep the Trainer signed out. | One code goes to the new inbox after confirmation. Old login remains until verified. The manager stays signed in and the Trainer signs in with the new address. Never request an authenticator or password-reset code. | | |
| UAT-008 | Correct a pending address using a second designated inbox. Check old and new notices as Trainer. Have the organiser simulate a lost response. | Old codes fail. One new delivery follows the saved correction within send limits. Notices contain no controls. Unresolved work blocks replacement and a result check sends nothing. | | |
| UAT-009 | Open a Trainer profile. Check the Trainer label above the name and the same first six fields as My Profile. Try editing allowed personal fields. Try restricted financial fields. | Permitted edits save; financial fields stay inaccessible. Owner-only actions are not available. | | |

## Clients, Trainers and package setup

Try the four combinations of client creation and Trainer creation permissions. Only permitted shortcuts should appear and each must open its own form. On an account without content editing, open View and confirm there are no editable fields. Try an incomplete title as an authorised editor and check where focus lands.

Type a name in a directory, dismiss the suggestions, then press the Up arrow. Verify the last name scrolls into view before you press Enter. Reverse a date range in Sessions and then correct only the opposite date. Check that the warning clears, results change and labels stay aligned. Repeat in Messages.

**Assigned Clients.** Open a Trainer with two active purchases for one client and another purchase for that client held by a different Trainer. Confirm one row, one count and one arrow. Check the client type and open the Package tab from the profile. Filter by each of the selected Trainer’s weekly frequencies, including a queued purchase. A frequency unique to the other Trainer must exclude the row. Clear the filter and confirm the original count.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-010 | Add an individual client. Try blank required fields and invalid details. Use Back/Edit, then confirm valid details. Enter a three-hour availability window. Preview the default, then change the session length to 45 minutes and review again. | Required fields are checked. Back/Edit keeps entered details. Only final confirmation creates the client, purchase and reviewed sessions, once. The first preview shows a one-hour booking. The second shows 45 minutes inside the shared window, and the saved bookings retain those times after reload. | | |
| UAT-011 | Add a couple with different details for each person. Later edit only one person. | Each person keeps their own name, birthday and contacts. The couple’s display name does not replace either person’s name. | | |
| UAT-012 | Browse/search clients and Trainers. Filter active records. Open a profile and refresh. | Lists and profiles agree. Missing information is not made up. Inactive Trainers are not offered as eligible replacements. | | |
| UAT-014 | Edit client contact details and remarks. Cancel once, then repeat and save. | Cancel leaves saved values unchanged. Save changes only the intended details; the people remain the same. | | |
| UAT-015 | Create a Trainer using a designated test inbox. Try missing required fields and an existing email before valid details. Open the actual invitation and complete the new Trainer sign-in. | Invalid entries leave no usable partial account. One valid Trainer account/invitation is created. Required password/authenticator setup works; qualifications remain optional. Repeat without hours. The confirmation and notices to the Owner and Trainer say Pending. The Trainer stays Pending until first sign-in and the first saved availability slot. | | |
| UAT-016 | With all four Danger Zone permissions off, try viewing Trainer rates and remuneration through the menus and supplied test links. | Rates and remuneration are hidden. You cannot change rates or approve pay. Next enable only Manage Trainer Rates, keeping Trainer details editing off. Saving a rate works in the demo and connected app. Editing the Trainer’s contact details remains unavailable. | | |
| UAT-018 | Try editing Trainer permissions without Manage Trainer Permissions. Have the Owner enable it, sign in again and change only Manage Schedules. | The four controls start read-only for an Admin without the grant. Only the selected setting changes after saving. | | |
| UAT-019 | Create/edit a package template. Try 0, 366 and a decimal session count. Check 12/24/36 sessions. Deactivate/reactivate the template. | Invalid counts are rejected. Standard validity is 90/180/270 days, counting the start date. Inactive templates cannot be bought; existing purchases keep their terms. | | |
| UAT-020 | Add a package to an existing client. Try today/past dates, then a future date overlapping another purchase with a different Trainer and non-conflicting sessions. Cancel, then save and reload. | Today/past starts are rejected. Cancel creates nothing. Overlapping validity is allowed; actual booking conflicts are rejected. Purchases retain separate Trainers, schedules, credits and expiry. | | |
| UAT-021 | Use developer-environment purchases prepared just before and on their Singapore activation dates. Refresh twice. Repeat with an inactive client or purchase. | An eligible purchase starts once on the correct Singapore date. Inactive records do not start. Previous credits, signatures and history stay unchanged. | | |

## Health notes and assessments

**Client and package permissions.** Ask the Owner to change your permissions. Apply [the four combinations](../business-rules.md#br-038) to an eligible client. When only Add and Edit Clients is on, create a Pending client and confirm **Add package now** is absent. With both on, create a client with a first package. With only Manage Client Packages on, add a package to an existing eligible client. With both off, verify permitted details remain readable. Revoke package access during a review. Confirm no change, duplicate booking or approval request after a stale Save and refresh.

With **Change Package Trainer** off, reactivate an eligible purchase and confirm the assigned Trainer is unchanged. Reassign Trainer stays hidden. Enable only Change Package Trainer and transfer an eligible active purchase. Verify that no purchase lifecycle action appears. Change the Trainer on one session under **Manage Sessions and Schedules** and verify the package assignment is unchanged.

- [ ] Try Complete with an invalid answer. Correct it, then check that the confirmation names the right form and person. Cancel and check that your entries remain. Confirm twice quickly. Only Confirm should spin, with the worksheet still behind it. Check for one saved result, one banner and focus on the updated card. Save as Draft should skip the confirmation.

Check **Manage Health Forms** separately from **Add and Edit Clients**. With form access on, import a PDF containing blanks, confirm the replacement and reopen the Draft. With form access off, open the same client again. Saved answers remain readable. Edit, Resume Draft, Complete, Import and Export are absent and no PDF is prepared. Try a previously open form after revocation. A stale save must fail without changing the record.


| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-022 | Open the initial assessment forms for both people in the test couple. Save different answers. | Each person has their own 11 forms and separate answers. | | |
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
| UAT-037 | In Client A’s Package tab, choose one package and reassign its Trainer to C. Try an unavailable replacement first. Compare every other package and past sessions. | Invalid replacement changes nothing. Only the selected package and its eligible future sessions change Trainer. Other packages, times, terms and completed/started/cancelled history stay unchanged. General Details lists the associated Trainers. | | |
| UAT-038 | Work with the designated test Trainer. Manually move a future booking. Change its fixed weekday and times on the client profile. Check Cancel and Save on phone, tablet browser in both orientations and desktop. Verify the enabled and disabled schedule controls. Inspect a separately scheduled additional purchase. | Every eligible upcoming booking follows the new weekday and times, including the manually moved booking. IDs and Trainers stay the same. Separate purchase schedules remain unchanged. Blocked staff have no schedule editor. | | |
| UAT-039 | With assistance: Use the prepared older schedules: one with a clear weekly match and one with an unclear match. Inspect the booking’s start/end times. | Clear matches work. Unclear matches or conflicts reject the entire change. Duration follows the displayed start/end times. | | |
| UAT-040 | After reassignment, compare the original Trainer, current Trainer and Trainer who completed the session. Check the booking alert has no Undo. | Changing assignment does not rewrite who originally owned or performed the session. Unknown historical attribution stays unknown; the manager recording completion is not made the performer. | | |

## Exercise plans, outcomes and completion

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
| UAT-051 | With Manage Sessions and Schedules on, choose the PDF and all three recordings. Deselect one, inspect the ZIP and try an empty selection. Replace a clip after review. Repeat with permission off. | Only selected clips appear in plan order. Empty selection disables export. Stale clips require fresh review. Off hides export and sharing. Only an explicit share action opens the share sheet. | | |

## Client, Trainer and purchase lifecycle

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-052 | Deactivate a test client with active and separately inactive purchases. Sign in as the assigned Trainer. | Client and affected purchases become inactive. Editing is blocked. Sessions, credits and history are retained. | | |
| UAT-053 | Reactivate that client after reviewing the schedule. Inspect separately inactive purchases and prepared older purchases with unclear history. | Only purchases disabled by that client action reactivate. Others remain inactive. Expiry/used credits stay the same; deleted sessions do not return. | | |
| UAT-054 | Deactivate one purchase, then review and reactivate it. Check other purchases and completed sessions. | Only that purchase changes. Expiry, used credits and history stay the same. Conflicts prevent reactivation; deactivation has no general Undo. | | |
| UAT-055 | On an inactive purchase, preview and confirm Delete Upcoming Sessions. Include Open, future, completed, cancelled and acknowledged sessions. | Only eligible unfinished Open/future sessions are deleted. Protected sessions and credits remain. Related pending requests are rejected; history remains. | | |
| UAT-056 | Use prepared developer records: Undo deletion within 24 hours with unchanged information and available recordings. Then try expired, changed and missing-recording examples. | Eligible Undo restores the original sessions but leaves the purchase inactive. Expired/conflicting cases are rejected without restoring only part of the records. | | |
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
| UAT-064 | Without Manage Remuneration, try cycles, Trainer pay details and approval through supplied test links. Then have the Owner grant Manage Remuneration, sign in again and filter by end month and status. | Without access, all pay reads and approvals are denied. With access, cycle rows show dates and status. Open a cycle to see the Trainer groups and amount toggle. | | |

## Reports, Exercise Library and recordings

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-067 | View progress for two purchases. Change exercise, filter and page; go Back. Expand a second chart. | Purchases do not mix. View choices are retained; only one chart is expanded. Unclear older results are not assigned to a purchase by guesswork. | | |
| UAT-068 | Expand a purchase in Progress and Past Progress with Manage Sessions and Schedules on and off. | Progress stays readable. Only the enabled setting offers Share. The report covers the selected purchase. No download or email action appears. | | |
| UAT-069 | Use Share to open a mail app or save the PDF to your own test destination if the device offers it. Cancel another share. With assistance, test unsupported file sharing and PDF preparation failure. | Progress has no Email or Download button. Cancellation records no share. Unsupported sharing offers Open PDF. If preparation fails, retry with Share. The app does not claim a message was delivered. | | |
| UAT-070 | Inspect Progress and Past Progress. With assistance, recover a share audit whose confirmation was lost. | Neither section displays sharing history. Verify the audit records the correct purchase and staff member once. Recovery never reopens the share sheet. | | |
| UAT-071 | Browse Exercise Library. As manager add/edit an exercise; try duplicate/reserved name, name over 180 characters and description over 2,000. | Invalid entries are rejected. Trainers see active exercises but cannot edit the catalogue. Existing session plans retain their saved names. | | |
| UAT-072 | Attach an allowed image/video. Try empty, unsupported and over-50-MiB files. Save, refresh and open the attachment. Reopen from a fresh sign-in or second permitted device on the developer website. | Allowed JPEG/PNG/WebP/MP4/WebM/MOV within the limit works. Invalid files are rejected, not shown as successfully saved. | | |
| UAT-073 | With assistance: Replace/remove a library attachment. Try opening the old attachment and try as someone without access. Interrupt an upload. Check from a second browser using the developer website; do not manually remove stored files. | Removed or private attachments cannot be newly opened. Interrupted saving can be checked without creating duplicate attachments. | | |
| UAT-074 | On your phone/tablet, record or select a test video through the developer website. Save, then play it from a fresh sign-in or second permitted device. Use separate records for replacement/removal. Try a clip with sound with Include original audio unchecked, then checked; listen to the preview and saved clip. | The deployed app saves and retrieves the correct permitted recording across devices. Converted unchecked clips are silent; checked clips retain original sound if present. An unavailable conversion warns that the original audio is unchanged. Exercise/credit records stay unchanged. Picture, sound and playback are usable; record any delay or failure. | | |
| UAT-075 | Use prepared developer-site recordings that are recent, expired or intentionally unavailable. Try edits after completion/inactivity; with a manager, remove access while a recording loads. Do not change device time or storage settings yourself. | Expired or missing clips cannot be opened. An open preview may finish after ordinary expiry. Closing it prevents reopening. Revoking viewing access closes it immediately. Restricted edits are blocked. Editing or Undo does not extend original expiry. | | |

## Two users editing and interrupted actions

Run the [shared rule checks](owner.md#shared-rule-checks) with this role’s own permissions. Record the role, screen and result in your test notes.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-076 | Work with the other manager in a separate browser. Both edit the same record; Owner saves first, then Admin saves the older edit. Repeat for client details, plan and schedule. | First save stays. Second user sees a clear message that changes have been made and must review them; no silent overwrite occurs. | | |
| UAT-077 | Keep an unsaved edit open while the other person saves a change. Wait for refresh, then Cancel and reopen. | Your draft is not silently replaced. Trying to save an outdated edit requires review. Cancel/reopen shows the latest saved information. | | |
| UAT-078 | Ask the assigned Trainer to join you. While Trainer edits, manager reassigns or deactivates the record. Trainer tries Save and Back. | The old edit cannot save after access is lost. Private information does not return through Back or a late response. | | |
| UAT-079 | With assistance: Open confirmation, then leave or sign out while loading is delayed. Open a different confirmation afterwards. | The old dialog does not reopen or confirm the new action. No action saves without its required confirmation. | | |
| UAT-080 | With the organiser, arrange a lost confirmation after a real developer-site save has finished. Repeat for client creation, profile, plan, completion, permission changes and recording. Watch the original button during recovery. Repeat with all confirmation reads unavailable, then sign in afresh. | The same button stays disabled with an inline spinner while the app checks. The background stays still. No extra button, recovery page or interim success appears. A confirmed result appears once. If all checks fail, one short banner reports uncertainty within ten seconds of the interrupted reply. No duplicate record, credit, approval, message or recording appears. If the organiser cannot confirm the save finished, mark Blocked. | | |
| UAT-081 | With the organiser, arrange a developer-site save failure known to occur before saving. Check, retry if offered and try a quick double-click once. | No partial information remains. A permitted retry produces at most one result without duplicate credits/notices. If the failure point cannot be confirmed, mark Blocked. | | |
| UAT-082 | With assistance: Start saving, then close the editor while its result is unclear. Visit another page and return. Try changing the pending action’s values. | The original action can still be checked. Closing the editor does not cancel a save already sent. New values do not silently replace the unresolved action. | | |
| UAT-083 | With the organiser, let a developer-site save succeed but prevent the updated page from loading. Restore connection and refresh. | The app keeps the successful save status. Refresh shows the saved change without asking you to save it again. | | |
| UAT-084 | Disconnect while editing notes. Reconnect as the same signed-in user. Repeat after signing out or changing accounts. | Only the same sign-in can recover the unsaved draft. Private notes stay hidden while identity is unconfirmed. Another account does not inherit the draft. | | |
| UAT-085 | With assistance: Leave a slow page loading. Sign out and sign in as another user before the old page finishes. | The old user’s information, errors and dialogs do not appear for the new user. | | |
| UAT-086 | During a separately agreed developer AWS interruption/recovery check, revisit a finished save and a save interrupted before completion. Ask the organiser to confirm which occurred; do not stop shared services yourself. | Finished changes survive recovery. Interrupted work leaves no partial change or duplicate when checked/retried. Mark Blocked if the controlled check has not been arranged. | | |

## Devices, navigation and response time

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-087 | Use only the keyboard for menus, fields, date/select/suggestion controls and dialogs. Try required and disabled controls. | Page/section headings have a consistent size and weight hierarchy; action buttons use regular weight across roles. Client/trainer creation entries use Add Client/Add Trainer. Session Overview shows share immediately left of Postpone and one Edit entry, with field changes preserving role permissions. Labels, focus and errors are clear. Check narrow-screen calendar labels, status badges, forms and dialogs for overlapping or clipped text. Menus stay on screen. Disabled controls do nothing; closing a dialog leaves focus in a sensible place. | | |
| UAT-088 | Edit a client, weekly schedule and plan. Sign, record video and share PDF. Scroll long pages and use date/file pickers. | No trapped scrolling, missed taps or hidden Save/Cancel. Drafts are retained. Signature, recording and sharing are usable; note any lag. | | |
| UAT-089 | With system rotation enabled, open a draft in the installed Android phone app and iPad Home Screen app. Rotate both ways. If the iPad turns upright, edit the draft in portrait and turn back. Relaunch in portrait with a fresh draft. Open and close the keyboard, switch apps and return, then check Back and Forward. Repeat in a browser tab. | Android requests portrait. On iPad, landscape is preferred. If the device rotates, the draft stays editable without a prompt, including after returning from the background. Check the edited values and focus in landscape. Portrait launch allows input. Daily verification still covers the private draft. Browser tabs work in both orientations. | | |
| UAT-090 | Use lists with many records. Change filters/pages, open a profile/session, go Back and refresh. | Counts, sorting and selected views remain correct. Navigation starts collapsed and only one category expands. Missing records do not become invented sessions. | | |
| UAT-091 | On the developer website, time first/repeated page opening, reviews, saving, PDF preparation and recording playback. Try Cancel/Back during a delay. Record device, connection and approximate seconds. | Progress and outcome are clear. No frozen controls or duplicate actions. In Remarks, record any noticeable/disruptive delay even if the action succeeds. | | |
| UAT-092 | Sign out, disconnect and revisit previously opened private pages and recordings. | Private information is not accessible offline after sign-out. Seeing the app’s empty screen does not mean you can access an account. | | |

| UAT-093 | Open Content with Manage Content off. Try the creation link, then ask the Owner to grant access and save a new entry. | Content stays readable. Creation and editing are hidden when off. An allowed save persists immediately with no approval request. | | |

## Account delivery and assisted recovery

Use the designated developer accounts and receiving inboxes. The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only. Authorised support recovers the Owner.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| LIVE-01 | Check actual sign-in, authenticator setup, password-recovery email and email-change verification on the developer website. Check a fresh sign-in after each change. | Emails reach the intended test inbox, valid codes work, invalid/expired codes fail and the correct new credentials are required. | | |
| LIVE-03 | Ask the Owner to reset your designated test profile. Try your old session, sign in and register one replacement. | No reset authority on your own account. Old sessions fail. You receive a security notice and use the same replacement entry for sign-in and daily verification. | | |
| LIVE-05 | With Trainer reset off, check that Security is absent. Have the Owner enable only Reset Trainer Authenticators, then sign in again. Verify the test Trainer independently and reset with your own unused code. | Only the Trainer has Security. Admins, including yourself, and the Owner remain protected. The Trainer’s sessions end, the Trainer receives an email and the shield stays amber until setup. Rates, pay and permission editing stay restricted. | | |
| LIVE-06 | Open another Trainer’s confirmation and ask the Owner to revoke reset access before submitting. | The old session cannot reset the Trainer. After sign-in Security is hidden and the Trainer’s original login still works. | | |

## Message selection and loading refinement checks

These cases require the UI refinement release; results remain blank until tested.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UI-MSG-01 | Flag a row. Switch among All, Unread and Read. Open an unread message and close it. Open it again and choose Mark as Unread. | The flag pins the message without changing its read state. Closing moves it to Read. The explicit choice returns it to Unread. Only the popup has read actions. | | |
| UI-LOAD-01 | Open a page that loads remotely, then enable the device’s reduced-motion setting and repeat. | The real page headings, controls and sections remain visible; only unavailable values shimmer. Background reads preserve loaded values. Reduced motion stops the shimmer; assistive technology still announces local loading. | | |

| UI-PKG-01 | Create a package with 47 validity days, then edit the catalogue validity after a test purchase. | Confirmation includes 47 days and respects catalogue access. The existing purchase retains its purchased terms. | | |
| UI-CLIENT-01 | Open New Client on desktop and phone. Compare client and emergency-contact name/phone fields. | Names and phone controls use matching widths; relationship follows the emergency mobile number, to its right where space permits. | | |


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
- [ ] Message footer links share one row above compact right-aligned Delete/unread actions, with matching heights and equal widths within each group. Client/Trainer labels omit View, and links still open the correct record. Undo/deadline and timestamps share each message row; narrow lists scroll locally.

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


## Additional device and configuration checks

Repeat the [field validation and interrupted action checks](owner.md#field-validation-and-interrupted-actions) for the records and actions this account can access. Check that losing permission closes the affected action without resending it or revealing another person’s draft.

These blank cases cover the [product requirements](../business-rules.md#product-requirements). Do not treat them as passed or available in the current deployment.

| Area | Planned check | Result | Remarks |
| --- | --- | --- | --- |
| Shared staff flows | Apply applicable owner cases for authentication, client email, creation name, tablet/date controls and PDF round-trip within the Admin’s current permissions. | | |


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

### Shared mobile controls — pending device acceptance

| Check | Expected result | Result / remarks |
| --- | --- | --- |
| Birthday entry | Enter 26101990 and then 26 10 1990. Both display 26/10/1990. The form rejects invalid dates. | |
| Open date or dropdown after typing | Previous keyboard closes; one app picker appears inside the available viewport. | |
| Reopen month/year or a long option list | Selected option is in view; only the menu scrolls, with page position retained. | |
| Phone/iPad keyboard, scrolling and rotation | Popup stays within the visual viewport; touch cancellation does not select or reopen it. | |
| Edit login email | Equal-width current/new inputs,44px arrow aligned with Cancel at the original Change Email position. No tick for pending/uncertain requests; completed verification shows the in-field tick without delaying sign-out. | |

Record hierarchy acceptance: visit each available client/trainer profile tab and Session Overview, Exercise Plan, Personal Notes, Client-Facing Summary and Acknowledgement. Section headings should be20px, body/values and empty records16px, labels14px; inspect phone/iPad wrapping and confirm empty messages never resemble headings. Physical results remain unrecorded.

Action sizing check: compare available Add/Edit/Save/Cancel/Reassign/Deactivate controls across record tabs, exercise library and remuneration. Expect32px action height,13px regular text, equal widths within each semantic group and6px corners; Edit stays natural-width. Icons are32px, while field-aligned controls and single-line inputs remain44px. Short labels remain readable and action groups wrap on phone/tablet. Result/remarks: __________.


Recording acceptance remains unexecuted: check [automatic save and reopened playback](../runbook.md#recording-save-and-playback-checks) on the physical device. Confirm successful preparation saves once, reopened Play renders video, failed conversion requires explicit original-file consent, and a lost save response recovers without a second upload. Record device/browser and visible result; no trace-export control should remain.

**Recording recovery on a device.** Keep the metadata indicator visible during a slow read. After a read or preparation failure, the same Save Video action retries preparation when there is no usable file. If the original can be saved, the warning must say it includes any audio and has no applied captions or later conversion. Verify that only an explicit Save Video uploads it. Cancel and select the clip again to try processing again. A lost save reply must never cause an automatic upload. Check native camera return separately.


### Responsive navigation and message list — pending device acceptance

| Check | Expected | Result / remarks |
| --- | --- | --- |
| iPad landscape and desktop: collapse and reopen navigation | Full-height narrow rail with centered chevron; page and draft remain mounted; preference survives reload | |
| Messages with sidebar open and collapsed, including long titles/statuses | Message / Date & Time / Status fit without horizontal scrolling; extra width primarily expands the Message column | |
| Open message from title, date, status or row whitespace | One detail opens; read styling updates; selection checkbox does not open it | |
| Session booking changes | A booking change message has no Undo action. | |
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


Banner layout follow-up (not executed on a physical device): check an authentication error at full viewport width; a signed-in action banner aligned to the full main area with navigation expanded and collapsed; phone full width; and daily unlock with a retained hidden workspace. Text and dismiss control must remain visible and tappable. Record actual device/browser/source and outcome.

Compact-action check — on phone and iPad, compare the 22 reviewed groups, including disabled/saving controls, Record/Attach labels and confirmation popups. Ordinary actions are32px high; Edit stays compact; group widths are equal and stable. Sign In/Verify fill the form width, and signing splits the row equally, both32px high. Email arrow matches its44px field. Back/Continue and Discard Changes fit on one line. Check page/popup containment and actual taps; desktop follows iPad. Result/remarks: __________.

## Structure-first loading and installed-app updates

| Check | Expected result | Result | Remarks |
| --- | --- | --- | --- |
| Open an authorized profile, session and each available tab on a slow connection | The actual headings, labels, grids and controls remain visible. Each unavailable value has one correctly positioned shimmer; unknown status has no semantic colour. Loaded values remain visible during background refresh. | | |
| Check the avatar menu, then return to the app when an update is available and the hourly check is due | The menu has no update command. A download shows file progress in the connection slot, then Reload. The screen stays usable. | | |
| Tap Reload during an edit or recording, then try with a second app window open | One tap preserves the draft and waits for the task to finish. With one window the update starts automatically once safe. With two windows, close the other window and tap Reload again. Verify session recovery and prepared views. | | |
| Return to the app, then start it with a completed update | Returning preserves the screen. A fresh single-window start can activate a waiting update before preparation. Verify MFA if due and open Clients and Messages without first-view shimmers. | | |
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

With the Owner, enable one grant at a time and sign in again. Verify rate editing, pay including Approve All, and all four Trainer permissions and Reset Trainer Authenticators independently. Confirm no access to Admin management or another Admin’s proposals. Revoke each grant and check the old session expires.

Without Manage Remuneration, check that no pay data is prefetched and no pay action is available. Result/remarks: __________.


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
| View a client with historical multiline answers and edit only one partner’s contact information. | The profile opens. The other partner and any newer shared note retain their saved values. | |
| Export mixed Chinese and English answers, inspect the print preview, edit in a form-capable viewer and import. | Both visible appearances and imported text match the intended answers. Selecting another file cannot confirm an older import. | |
| Share a session summary with no recordings while a colleague updates the plan. | The PDF uses the reviewed wording. Changed source details require review before sharing. | |
| Change an email address on one device and complete verification on another. | The previous pending address disappears on refresh. A superseded code cannot replace the newer choice. | |
