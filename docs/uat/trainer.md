# Trainer — Developer AWS acceptance worksheet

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

**Popup drafts.** Repeat the [Owner popup checks](owner.md#owner-and-trainer-walkthrough) for the actions this account can access. Use an assigned client and include an unsaved recording and both signature fields.

**Navigation check.** Trainer lists Sessions and Clients. System lists Profile and Messages. Check Remuneration separately. Check that Import and Export follow **Manage Health Forms** on eligible assignments.

## Sign-in and account access

For Step 4, open the Home Screen app on iPhone or iPad. Sign in, tap the top-right avatar → **Enable notifications** → **Allow**. Check that the option changes to **Disable notifications**. Lock the phone without signing out. Have the Owner toggle **Change Availability** under your Trainer permissions on another device. Confirm a **Permissions updated** device alert and a separate Message. Restore the original setting and record device delivery separately from the in-app result.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-001 | Open Sign in in a browser. Check Install OneFitfinity under Forgot password? and dismiss the offer or instructions. Check that an installed window hides Install. Sign in and verify the daily authenticator. Open a page, switch apps and return. Refresh the page. Sign out, then press Back. | Verify shows Verifying with a small circle and no dots. After successful verification, “Lifting the weights...” appears during first dashboard preparation. Returning to a mounted page does not replay it. Only permitted information appears. Private pages do not return after sign-out. | | |
| UAT-002 | Try a wrong password, wrong code and expired code. Then sign in correctly. | Clear errors appear. Correct details let you sign in; another person’s information never appears. | | |
| UAT-003 | Use your designated developer AWS account. Follow Steps 1–3 of the invitation. In Microsoft Authenticator choose your own account name and paste the exact portal setup key. Try fewer than 15 characters, a space, then a valid 15–128-character password. | Invalid passwords are rejected. A valid password works. Authenticator setup cannot be skipped. | | |
| UAT-004 | Change your password: try the wrong current password, mismatched confirmation, then correct details. Sign in again. | Only the valid change succeeds. Your new password works at the next sign-in. | | |
| UAT-005 | Use Forgot Password for your designated developer account. Read the actual email in your test inbox. Try an invalid/expired code, then the valid code and a new password. | Only valid recovery changes the password. Sign-in shows a single dismissible success banner at the top and no duplicate under the logo. The authenticator is still required. | | |
| UAT-006 | Look for Create Admin and try the supplied test link. | The action is unavailable or denied. No Admin account is created. | | |
| UAT-007 | Open My Profile. Check Profile above the name, Role set to Trainer and the professional details below. Check General Information in view and edit modes, including with Manage Schedules off. Save a permitted change and reopen the profile. Use the email pencil. Request a code and reopen the profile. Only the current address and pencil should appear. Open the pencil again, cancel, then request a new code and verify it in the editor. Also inspect the private notice. | [BR-037](../business-rules.md#br-037) allows mobile number, birthday, gender, Trainer type and qualifications. Saved edits persist. Public profile is absent in both modes. The Trainer cannot change their name, rates or permissions. Old login stays active until verification. The notice has no address, code or actions. After completion sign in with the new address and existing authenticator. | | |
| UAT-008 | Correct a pending address using a second designated inbox. Check old and new notices as Trainer. Have the organiser simulate a lost response. | Old codes fail. One new delivery follows the approved correction within send limits. Notices contain no controls. Unresolved work blocks replacement and a result check sends nothing. | | |
| UAT-009 | Open your profile. Edit permitted personal fields; try changing your name and rates. | Permitted personal changes save. Protected name and rates cannot be changed through your self-profile. | | |

## Clients, Trainers and package setup

Cover a booking for a client whose next package belongs to you and starts later. Open the client from a freshly loaded list and again from the booking. Both paths should allow the same separately granted contact, health form and own-package actions. Check that the covered package and coaching notes remain read-only. Pass the booking on and confirm the temporary access ends while the future package still appears.

Check that a corrected Late / No-show entry no longer shows the current Late / No-show label in History. Compare two sessions on the same day in Progress and Remuneration. Use their start times to verify the order and open the intended session. Check the approval date against the Message in Singapore time.

- [ ] Pair an Owner with a Trainer allowed to add clients. The Trainer creates a client without a package and another with a package. Verify one **New client** inbox entry for each on the Owner account. Check the foreground banner and, with Owner alerts enabled, the generic alert on an opted-in locked device. The pending client gets no welcome email.
- [ ] Check both time fields on a phone, portrait and landscape iPad, and desktop. Tap away from the clock icon. With both parties free from 09:00 to 12:00, select a 60-minute session at 10:15. Check 11:15 as the end. Try 11:01 as the start and verify it cannot continue. Verify that Back preserves a valid choice and a booking made by another user before confirmation prevents a conflicting purchase.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-012 | Browse the client and Trainer lists available to you; open a permitted profile and refresh. | Only permitted information appears. Inactive Trainers are not offered as eligible replacements; missing details are not invented. | | |
| UAT-013 | Open assigned Client A. Try Client B’s profile using the organiser’s test link. Try a missing-record link. | Client A is available as permitted. Client B’s private profile and missing records reveal no private information. | | |
| UAT-016 | View your own rates. Try changing them and try another Trainer’s financial information. | You can view permitted own rates but cannot change them or read another Trainer’s private financial information. | | |
| UAT-017 | Edit your availability. Try overlapping/invalid times, then valid times. Try changing another Trainer’s availability. | Valid changes to your own availability save. Invalid times and changes to another Trainer are rejected. | | |
| UAT-018 | Review the four permissions on your profile. Have a manager change Manage Schedules and try to change it yourself. | Your settings are read-only. The current schedule permission controls availability, weekly changes, booking changes and postponement. | | |
| UAT-T01 | Try Add Client and contact edits with Add and Edit Clients off and Manage Health Forms on. Open Health & Assessments for an assigned client. Repeat after the Owner enables contact edits. Reopen the assigned client after saving. | Health & Assessments opens and permits form edits and transfers both times. Creation and eligible contact edits require Add and Edit Clients. Editing contact details preserves coaching notes. An unrelated client stays inaccessible. | | |
| UAT-T02 | Ask the Owner to grant only Manage Client Packages. Add a purchase for yourself on an eligible assigned client, deactivate it and review Delete Upcoming Sessions. Repeat with a booking assigned to someone else. | Only your own eligible purchases and sessions can change. Protected history remains. Reactivate the eligible purchase without changing its Trainer. Catalogue changes and self-granted access remain unavailable. | | |

## Health notes and assessments

**Client and package permissions.** Ask the Owner to change your permissions. Apply [the four combinations](../business-rules.md#br-038) to an eligible client. When only Add and Edit Clients is on, create a Pending client and confirm **Add package now** is absent. With both on, create a client with a first package. With only Manage Client Packages on, add a package to an existing eligible client. With both off, verify permitted details remain readable. Revoke package access during a review. Confirm no change, duplicate booking or approval request after a stale Save and refresh.

For an eligible assigned client, restore your own package and check that the Trainer stays the same. Try a purchase with unfinished cover assigned to another Trainer. The package action stays unavailable. Manage Schedules may allow one session to change Trainer. Permanent reassignment is unavailable.

Check **Manage Health Forms** separately from **Add and Edit Clients**. With form access on, import a PDF containing blanks, confirm the replacement and reopen the Draft. With form access off, open the same client again. Saved answers remain readable. Edit, Resume Draft, Complete, Import and Export are absent and no PDF is prepared. Try a previously open form after revocation. A stale save must fail without changing the record.


- [ ] Try Complete with an invalid answer. Correct it, then check that the confirmation names the right form and person. Cancel and check that your entries remain. Confirm twice quickly. Only Confirm should spin, with the worksheet still behind it. Check for one saved result, one banner and focus on the updated card. Save as Draft should skip the confirmation.
- [ ] Open all 11 forms. Check the original page layouts, current controls and DD/MM/YYYY dates on their printed lines. Pan the page on a narrow screen, reach both edges, save a draft and reopen it. Check that a completed record is read-only and the two people in a couple retain separate answers.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-023 | Open an eligible assigned client’s saved form. Save a draft, then choose Complete and Confirm. Repeat after the Owner disables Manage Health Forms while leaving Add and Edit Clients enabled. Check an unrelated client too. | The saved form stays readable after revocation. Edit, Resume Draft, Complete, Import and Export disappear. The unrelated client’s health data stays private. | | |
| UAT-027 | Open general notes for an inactive assigned client and try editing. Also try initial assessment forms. | Inactive notes are read-only; initial 11 forms remain inaccessible. No private form answers are disclosed. | | |

## Sessions and schedules

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-028 | Open Calendar with no filter. Choose a date, collapse the filter and switch between Weekly and Monthly. Open a session and go Back. | Weekly starts today and covers seven days. Selecting a date shows one range label. Monthly shows one month and year with a Monday start and count badges. No duplicate filter count. Back restores the selected calendar. | | |
| UAT-029 | Open a busy weekly day and records from current and earlier assignments. | All permitted weekly sessions appear. Historical viewing does not allow restricted editing or full access to another Trainer’s client. | | |
| UAT-032 | Preview and confirm postponement. Try the same action on a started or completed session. | An eligible session becomes Open without a date/time or session number. Other bookings stay in place. Started/completed sessions cannot be postponed. | | |
| UAT-033 | Open a future session as a Trainer with Manage Schedules off. Have the Owner enable it and reopen the same session. Change its time and save. | Edit and Postpone are absent while blocked. Once allowed, the booking changes once and no approval request appears. | | |
| UAT-034 | Change a future booking to a different Trainer. Try an overlapping booking and a valid replacement. | A conflict leaves the original booking unchanged. A valid change saves directly and updates both Trainers’ views. | | |
| UAT-035 | With Manage Schedules on, change the time and Trainer for one booking. Also try a past/current start and an unavailable replacement. | Valid changes save directly. Manage Schedules does not allow past times, conflicts or another Trainer’s records. | | |
| UAT-036 | Work with the designated test manager. Cancel A’s pending request as A. Try as B and after a decision. In two browsers, cancel and decide at nearly the same time. | Only the requesting Trainer can cancel a pending request. Only one competing action succeeds; the change and notices are not duplicated. | | |
| UAT-038 | Work with the designated test manager. Manually move a future booking. Change its fixed weekday and times on the client profile. Check Cancel and Save on phone, tablet browser in both orientations and desktop. Verify the enabled and disabled schedule controls. Inspect a separately scheduled additional purchase. | Every eligible upcoming booking follows the new weekday and times, including the manually moved booking. IDs and Trainers stay the same. Separate purchase schedules remain unchanged. Blocked staff have no schedule editor. | | |
| UAT-040 | Have the Owner change the Trainer and time together. Read Messages as both Trainers. Repeat with an authorized Admin and verify the change immediately. After reassignment, compare the original Trainer, current Trainer and Trainer who completed the session. Check the booking alert has no Undo. | The outgoing Trainer gets one private removal showing only the old slot, with no links or Undo. The incoming Trainer gets the new booking only after the change commits. Changing assignment does not rewrite who originally owned or performed the session. Unknown historical attribution stays unknown; the manager recording completion is not made the performer. | | |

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
| UAT-051 | Open Export Summary with three saved clips. Select the summary and all videos. Deselect one during preparation. Cancel the picker, then retry. Test an unavailable clip, an unsupported combination and an empty selection. | The dialog opens immediately. Download PDF contains captions. Share files offers one PDF and exactly the selected playable files in one picker. An empty selection disables export. Failure names the step and preserves choices. Cancellation stays silent. Record preparation time and verify real receipt separately. | | |

## Client, Trainer and purchase lifecycle

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-058 | While signed in, ask the manager to deactivate your test Trainer account. Try existing/new sign-in. After reactivation, sign in again and check assignments. | Old sign-ins stay ended. Fresh sign-in is required. Reassigned sessions are not reclaimed. A separately disabled login is not silently re-enabled. | | |

## Messages, Undo, content and remuneration

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-059 | Filter Messages; mark a message read, then unread. View it as another recipient. Check Dashboard reminders. Open a session ready-for-review notice and follow its session link. | Filters do not mark messages read. Each recipient keeps their own read state. Dashboard shows up to three reminders while the total counts all visible reminders. A session ready-for-review notice offers only its permitted session link, which opens the matching session. | | |
| UAT-060 | Dismiss a renewal reminder. Refresh; check another recipient and another client. | Only the permitted reminder changes. Reading alone does not dismiss it. Unrelated reminders remain unchanged. In All Messages and its popup, the removed reminder shows a grey status beside the read/unread control. | | |
| UAT-061 | Open the deletion alert for a package involving your sessions. | The Trainer cannot undo a deletion. | | |
| UAT-062 | Postpone and set a new date. Save a recording, outcome and client summary, then open WhatsApp. Complete an eligible session. | Booking alerts and completion remain. The four intermediate actions are quiet. No action here offers Undo. | | |
| UAT-063 | Try content management and its supplied developer-site test link. | Content editing is unavailable or denied. No content can be changed. | | |
| UAT-064 | Filter your cycles by end year, end month and status. Open a cycle and check your own breakdown. Try another Trainer’s detail and the approval action. | Only your permitted own records are visible. Other Trainers’ finances and pay approval are unavailable or denied. | | |

## Reports, Exercise Library and recordings

- [ ] Run the [55-second recording check](../runbook.md#recording-save-and-playback-checks). Verify immediate playback from the saved camera without leaving the session.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-067 | View progress for two purchases. Change exercise, filter and page; go Back. Expand a second chart. | Purchases do not mix. View choices are retained; only one chart is expanded. Unclear older results are not assigned to a purchase by guesswork. | | |
| UAT-068 | Expand a purchase in Progress and then in Past Progress. Verify that Share is the only report action. Refresh, then choose another purchase or change its content. | All recorded exercises are included. The PDF stays matched to the current purchase/content; an older preparation cannot replace it. | | |
| UAT-069 | Use Share to open a mail app or save the PDF to your own test destination if the device offers it. Cancel another share. With assistance, test unsupported file sharing and PDF preparation failure. | Progress has no Email or Download button. Cancellation records no share. Unsupported sharing offers Open PDF. If preparation fails, retry with Share. The app does not claim a message was delivered. | | |
| UAT-070 | Try report history for your assigned client and another client using supplied developer-site test links. | Report history is unavailable to Trainers; no history entries are disclosed. Permitted report viewing/sharing remains separate. | | |
| UAT-071 | Browse Exercise Library. Try adding/editing an exercise and opening an inactive catalogue entry. | Active permitted exercises are visible. Catalogue editing is unavailable or denied; inactive entries are not offered. | | |
| UAT-073 | With assistance: Ask a manager to replace/remove a library attachment. Try the old attachment and a supplied restricted link. Check from a second browser using the developer website; do not manually remove stored files. | Removed/restricted media cannot be newly opened. You cannot replace or remove library attachments. | | |
| UAT-074 | Run the same steps on a Samsung Galaxy A07 in installed Chrome and on an iPad in landscape. Record each device’s OS, browser, deployed revision and result separately. Open an exercise and tap Record. Cancel once, then record a short clip with the native camera and tap OK. Wait for successful preparation to save automatically, then reopen and tap Play from a fresh sign-in or second permitted device. If conversion fails, review the original-file warning before explicitly choosing Save Video. Also attach the same short MP4 on both devices. Use separate records for replacement/removal. Try a clip with sound with Include original audio unchecked, then checked; listen to the preview and saved clip. | Cancel leaves the exercise unchanged and offers another recording or attachment. OK returns to the same exercise; successful preparation saves once automatically. An unprocessed original requires explicit consent; unusable files report a banner without claiming success. Saving attaches the permitted recording and it plays after a fresh sign-in. Converted unchecked clips are silent; checked clips retain original sound if present. An unavailable conversion warns that the original audio is unchanged. Exercise/credit records stay unchanged. Picture, sound and playback are usable; record any delay or failure. | | |
| UAT-075 | Use prepared developer-site recordings that are recent, expired or intentionally unavailable. Try edits after completion/inactivity; with a manager, remove access while a recording loads. Do not change device time or storage settings yourself. | Expired or missing clips cannot be opened. An open preview may finish after ordinary expiry. Closing it prevents reopening. Revoking viewing access closes it immediately. Restricted edits are blocked. Editing or Undo does not extend original expiry. | | |

## Two users editing and interrupted actions

Run the [shared rule checks](owner.md#shared-rule-checks) with this role’s own permissions. Record the role, screen and result in your test notes.

**Permission change during Add Client.** Enter both partners’ contact details and choose a first package. Have the Owner remove only Manage Client Packages. Confirm that the first step retains the names and contact details, clears the purchase and allows a separate client-only confirmation. Repeat with Add and Edit Clients withdrawn and confirm the wizard closes without creating a record.

**Interrupted assessment.** With synthetic data, interrupt a save response. Check another client and the other partner. Neither should offer the interrupted answers. Return to the affected person, have the Owner remove Manage Health Forms and check the saved forms. Confirm read-only access without a repeated write. Restore the grant and retry a failed PDF preparation for one unchanged person. Confirm one export record for that request.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UAT-077 | Keep an unsaved edit open while the other person saves a change. Wait for refresh, then Cancel and reopen. | Your draft is not silently replaced. Trying to save an outdated edit requires review. Cancel/reopen shows the latest saved information. | | |
| UAT-078 | Keep a client/session edit open while the manager reassigns or deactivates the record. Try Save and Back. | The old edit cannot save after access is lost. Private information does not return through Back or a late response. | | |
| UAT-079 | With assistance: Open confirmation, then leave or sign out while loading is delayed. Open a different confirmation afterwards. | The old dialog does not reopen or confirm the new action. No action saves without its required confirmation. | | |
| UAT-080 | With the organiser, arrange a lost confirmation after a real developer-site save has finished. Repeat for notes, plan, completion and recording. Watch the original button during recovery. Repeat with all confirmation reads unavailable, then sign in afresh. | The same button stays disabled with an inline spinner while the app checks. The background stays still. No extra button, recovery page or interim success appears. A confirmed result appears once. If all checks fail, one short banner reports uncertainty within ten seconds of the interrupted reply. No duplicate record, credit, approval, message or recording appears. If the organiser cannot confirm the save finished, mark Blocked. | | |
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

## Account delivery and assisted recovery

Use the designated developer accounts and receiving inboxes. The Owner can reset active Admins and Trainers. An Admin with **Reset Trainer Authenticators** can reset active Trainers only. Authorised support recovers the Owner.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| LIVE-01 | Check actual sign-in, authenticator setup, password-recovery email and email-change verification on the developer website. Check a fresh sign-in after each change. | Emails reach the intended test inbox, valid codes work, invalid/expired codes fail and the correct new credentials are required. | | |
| LIVE-03 | Ask the Owner or an authorised Admin to reset your designated test profile. Try your old session, sign in and register one replacement. | No reset authority on your own account. Old sessions fail. You receive a security notice and use the same replacement entry for sign-in and daily verification. | | |

## Message selection and loading refinement checks

These cases require the UI refinement release; results remain blank until tested.

| Case | What to do | What should happen | Result | Remarks |
| --- | --- | --- | --- | --- |
| UI-MSG-01 | Flag a row. Switch among All, Unread and Read. Open an unread message and close it. Open it again and choose Mark as Unread. | The flag pins the message without changing its read state. Closing moves it to Read. The explicit choice returns it to Unread. Only the popup has read actions. | | |
| UI-LOAD-01 | Open a page that loads remotely, then enable the device’s reduced-motion setting and repeat. | The real page headings, controls and sections remain visible; only unavailable values shimmer. Background reads preserve loaded values. Reduced motion stops the shimmer; assistive technology still announces local loading. | | |


### Session cover and creation feedback

Check [cover permissions](../business-rules.md#br-015) with three separate Trainer accounts and a designated test booking. Use test data only.

1. Have package Trainer A hand the booking to B. Compare the icon at the bottom of the name in Sessions, Calendar and Session Overview. Hover on desktop or tap on a touch screen. Dismiss the explanation outside it. The booking stays closed until the row is tapped separately.
2. A can inspect the covered session from the client and the main list without editing it. Enable every Trainer permission for B and open the temporary profile from the booking. Read the notes, a saved draft, package details and progress. Confirm there are no Edit, Deactivate Client, Add Package, Deactivate Package, Reactivate, Delete Sessions, Reassign, Resume Draft, Import, Export or Share controls. Check that cover grants no permanent roster entry or unrelated booking. Repeat with B’s separate purchase for the same client starting next week. Compare before, during and after cover. B keeps the permitted general edits, health form actions and package options for B’s own purchase. A’s purchase shows A’s name and offers B no changes. During cover B can read the coaching notes. After cover, B loses that temporary access until their own package starts.
3. Keep B’s profile open on another device. Have B hand the booking to C. B loses temporary access and cannot reopen it using Back or an old message. A gets one linked reassignment update. C receives the assignment. Repeat with another live cover booking for B. That separate grant must survive.
4. On eligible test bookings check completion, Late / No-show and correction against the [recipient matrix](../code-owners/notifications.md#direct-booking-transfer). Verify the package Trainer’s read-only view, private lock screens, and no duplicate self-alert. Check the covering Trainer’s temporary profile closes when the last grant ends.
5. For each creation available to your role, cancel confirmation once. Confirm again and double-tap. Only the disabled Confirm button shows a spinner. The background stays still and the dialog closes directly to a banner and one outlined row on its sorted page. Include a record on page two. Record any intermediate screen as a failure.
6. Assign B a different package for the same client. B can share progress for their own eligible package. Confirm B cannot share the other package’s progress or edit its finished cover session. A can play its saved recording.
7. Interrupt B’s connection after submitting a handoff to C. On return, check that recovery cannot reopen the old booking, expose another Trainer’s details or repeat the transfer. Leave a separate booking in progress and verify its draft survives. Reopen the earlier A-to-B message as the Owner and check it has no new link to C.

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
| Trainer authority | Check client editing, health forms, packages and scheduling independently, including assignment boundaries and the client email warning. | | |
| Session sign-off | PT sign-off in addition to client; missing sign-off must not silently complete the session. | | |
| Device/session | Active-use token refresh, tab switching, pending MFA return, daily MFA after implementation, iPad landscape/custom dropdowns and date formatting. | | |


### Background reads and app return — pending physical acceptance

| Check | Expected result | Result / remarks |
| --- | --- | --- |
| Return within30 minutes with a page/edit open | Same page, tab, scroll and draft; no full-page refresh. | |
| Slow or failed inbox while opening a client page | Client page becomes usable independently; only the inbox reports its loading/error state. | |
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
| Purchase-based directory scope | Open a client with only a future, inactive or exhausted purchase assigned to you. Basic profile remains available, private coaching remarks/health notes are withheld, and no forbidden notes request blocks the page. Confirm unrelated clients remain absent. | | |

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


Control check — check the email pencil beside the value and disabled email during general profile edit; full-width Sign In/Verify; separate Client and Trainer signing rows, a start-time hint before eligibility and an eye with a green tick after signing; circled password information inside the new-password field, keyboard-operable without submitting.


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
| Sign in with historical-only access to a client | Unavailable progress is neither prefetched nor offered; permitted historical session access remains available and login completes. | | |
| Interrupt initial preparation, then retry | Dashboard is not published with incomplete groups; retry completes without an endless loader. | | |
| Make a permitted edit, then revisit its list and detail | The confirmed result or revalidated affected data appears; unrelated cached pages remain reusable. An uncertain save checks its original receipt, without automatically submitting another write. | | |
| Leave the app hidden/offline, then return; cross the daily MFA deadline | No repeated background polling or automatic full reload. Actual page structure stays mounted; required MFA blocks private interaction until verified. | | |
| Withdraw access or switch accounts while a read is pending | Old/denied values and disallowed editors cannot reappear. Same-session transient failures retain permitted drafts. | | |

Trainer-specific: verify self-profile proof, assigned/coached client scope, permitted Add Client and self-only pay. An unassigned client must not remain visible after a current denial. Result/remarks: __________.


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
| Have the organiser interrupt confirmation for one partner’s form save. Open the second partner, save a different answer and return to the first. | The second save is independent. The original draft and its outcome belong only to the first partner. | |
| Leave a booking open while another user changes it without generating a message. Repeat after reconnecting. | Session details, the list and calendar refresh. An active draft remains protected while authorised. If access ends the booking becomes unavailable. | |
| Leave one message action pending, open another unread message and close it. Repeat after marking the original on another device. | Each message reflects its own read state. Undo checks only the selected message and its current eligibility. | |
| Review a fixed weekly schedule that includes a manually moved session and a separate purchase. | The confirmation explains manual moves. Only future bookings on the reviewed purchase move. | |
