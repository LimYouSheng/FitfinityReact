# OneFitfinity · Developer UAT

[Fillable developer checklist](developer.pdf)

- Use the installed app with designated test accounts, inboxes, files and records only.
- Run each case in the roles shown. For shared tasks, use a different account on each device.
- Use a booking that has already started for signing. Use future bookings for schedule changes.
- Only change access, approve pay or send files on agreed test records. Never record private details or codes in Notes.
- Mark P for passed, F for failed or B for blocked. Leave untested boxes blank. Only the listed roles take part.
- If a delay or interruption does not happen, leave that check blank. Do not disrupt anyone’s connection.

| Test details | Fill in |
| --- | --- |
| Tester and date | |
| Device and software version | |
| App version | |
| Other tester | |
| Test client and booking | |
| Test results and time taken | |

## Find a check

- [Sign-in and account access](#sign-in-and-account-access)
- [Clients, Trainers and packages](#clients-trainers-and-packages)
- [Health notes and assessments](#health-notes-and-assessments)
- [Sessions and schedules](#sessions-and-schedules)
- [Exercise plans and signing](#exercise-plans-and-signing)
- [Deactivation and reactivation](#deactivation-and-reactivation)
- [Messages and reminders](#messages-and-reminders)
- [Content and pay](#content-and-pay)
- [Reports, Exercise Library and recordings](#reports-exercise-library-and-recordings)
- [Field validation and interrupted actions](#field-validation-and-interrupted-actions)
- [Moving around the app](#moving-around-the-app)
- [Account changes](#account-changes)
- [Display and message controls](#display-and-message-controls)
- [Owner and Trainer walkthrough](#owner-and-trainer-walkthrough)
- [Shared rule checks](#shared-rule-checks)
- [Session cover](#session-cover)
- [Forms and file sharing](#forms-and-file-sharing)
- [Calendar and in-app banners](#calendar-and-in-app-banners)
- [Notifications and pay](#notifications-and-pay)
- [Returning to the app](#returning-to-the-app)
- [Two Home Screen apps on one physical iPad](#two-home-screen-apps-on-one-physical-ipad)

## Sign-in and account access

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-001 | Open OneFitfinity from its icon, sign in and open a record. Switch apps and come back. Sign out, confirm and reopen OneFitfinity. | Your record stays open during a short switch. After sign-out, you cannot get back to private details with Back. |  |  |  |  |
| UAT-002 | Try an incorrect password, then an incorrect or expired six-digit code. Try again with the correct details. | Each mistake gets a clear explanation. The right details let you continue. |  |  |  |  |
| UAT-003 | Check your invitation for the right role and seven-day sign-in details. Use them in the app. Try a short password and one with a space. Choose a password of 15 to 128 characters without spaces. Set up your authenticator once and enter its code. | The app rejects the short password and the space. One authenticator entry works. You can choose any name for that entry. |  |  |  |  |
| UAT-004 | In **Change Password**, try the wrong current password, then two different new passwords. Correct both and save. Sign in again. | Only matching, valid details work. Use the new password next time. |  |  |  |  |
| UAT-005 | Choose **Forgot password?** and request a code for your test account. Try an incorrect code, then the correct one. Set a new password and sign in. | One success banner appears at the top. The same message does not appear again below the logo. Your authenticator is still required. |  |  |  |  |
| UAT-005a | Open **My Profile** and check your mobile number, birthday, gender and Admin role. Tap the email pencil. Request a change, leave the profile and reopen the pencil. Try a wrong code, then the right one. | The current address remains until verification. You can resume verification from the pencil. You sign in again with the verified address. | — |  | — |  |
| UAT-006 | Open **Admin** and start adding an Admin. Cancel once. Repeat with a test address and confirm once. | Cancel adds nobody. A successful save shows one highlighted account and sends one invitation. |  | — | — |  |
| UAT-006 | Open the menu and look for a way to add an Admin. | Only the Owner can add an Admin. This action is unavailable to you. | — |  |  |  |
| UAT-007 | Open a test Trainer’s profile. Tap the email pencil, request a new address and cancel. Repeat and have the Trainer verify the new address. Try the same steps with the Trainer signed out and finish the change as an authorised manager. | The old address works until verification. Only the new inbox gets the verification code. The manager stays signed in and the Trainer can sign in with the new address. |  |  | — |  |
| UAT-007 | Open **My Profile**. With **Manage Schedules** off, edit and save your mobile number, birthday, gender, Trainer type or qualifications. Reopen your profile. Use the email pencil to start, cancel and complete a change. | Your allowed edits stay saved. **Public profile** never appears, even in Edit. Your old email works until you verify the new one. Keep your existing authenticator. | — | — |  |  |
| UAT-008 | Start an email change on the test account. Correct the new address before finishing. Try the earlier code, then the code for the corrected address. | Only the latest code works. A notice in Messages does not display a private code or offer a second way to change the address. |  |  |  |  |
| UAT-009 | Compare **My Profile** with a Trainer’s General Information. Change a contact detail and try the birthday picker in both themes. Save and reopen. | Both profiles start with Name, Mobile Number, Email, Birthday, Gender and Role. The selected day stands out. The sign-in email has a separate pencil. |  | — | — |  |
| UAT-009 | Open a Trainer’s General Information. Change a permitted contact field, save and reopen. Check rates with and without permission. | The permitted detail changes. Rates remain hidden when you cannot view them. Changing contact details does not change pay. | — |  | — |  |
| UAT-009 | Open **My Profile** and choose Edit. Look for ways to change your name, rates or permissions. | You can edit your personal details. Your name, rates and permissions stay under manager control. | — | — |  |  |

## Clients, Trainers and packages

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-010 | Choose **Add Client**. Try missing and invalid details. Enter a three-hour availability window. Compare one-hour and 45-minute sessions. Go back, correct one field and finish. | Other entries remain. Available start times fit inside both people’s schedules. The bookings use the times you chose. |  |  | — |  |
| UAT-011 | Add a couple. Enter different contact details for each person. Switch between them, change just one person’s details and reopen both. | The couple appears once. Each person keeps their own details. Gym membership is a shared Yes or No choice. |  |  | — |  |
| UAT-012 | Search for a person using part of their name and then two words with extra spaces. Filter the list and open the same person twice. | The matches and profile agree. Only people you may see appear. A missing detail stays empty. Inactive Trainers are unavailable for new assignments. |  |  |  |  |
| UAT-013 | Open one of your assigned clients. Search for a client assigned only to another Trainer. If you previously had access, try the old message link too. | Your own client opens. Someone else’s private client details stay hidden unless you have a separate assignment. | — | — |  |  |
| UAT-014 | Edit a client’s contact details and remarks. Cancel, then repeat and save. Reopen the client. | Cancel leaves both unchanged. Only the fields you saved change. |  |  | — |  |
| UAT-015 | Choose **Add Trainer**. Try missing fields and an email already in use. Then use a new test address. Check the profile before and after the Trainer first signs in. | Invalid details do not create an account. The new Trainer is Pending until the requirements shown on the profile are met. **First Sign-in** clears after setup. |  |  | — |  |
| UAT-016 | Change one test Trainer’s rates. Ask an Admin without rate access to open the same profile. Check an already approved pay cycle. | The new rates appear only where permitted. Earlier approved pay stays the same. |  | — | — |  |
| UAT-016 | With all four **Danger Zone** permissions off, open a Trainer and look for rates and Remuneration. Ask the Owner to turn on just one permission and check again. | Only the newly permitted information or action appears. The other three permissions stay off. | — |  | — |  |
| UAT-016 | View your own rates and pay. Look for an edit option or another Trainer’s amounts. | You cannot change your rates or read another Trainer’s pay. | — | — |  |  |
| UAT-017 | With **Manage Schedules** on, edit your availability. Try overlapping times, an end before the start and two periods that meet at the same time. Save and reopen. | Invalid times are rejected. Back-to-back periods are allowed. Only your own availability changes. | — | — |  |  |
| UAT-018 | Compare the permissions on a Trainer you add and a Trainer added by an Admin. Change one permission, save and reopen. | All four start on when the Owner adds the Trainer. For an Admin adding a Trainer, only Manage Health Forms starts on. Changing one leaves the others alone. |  | — | — |  |
| UAT-018 | Look for Edit in a Trainer’s Permissions. Ask the Owner to enable **Manage Trainer Permissions**. Change only **Manage Schedules** and reopen. | You can view the settings but cannot change them without permission. Only the selected setting changes. | — |  | — |  |
| UAT-018 | Open your four permissions. Have a manager change **Manage Schedules**. Try to change it yourself. | The setting updates. You cannot change your own permissions. | — | — |  |  |
| UAT-T01 | On an assigned client, open **Health & Assessments** with **Manage Health Forms** on and **Add and Edit Clients** off. Repeat with both on. | Forms, Import and Export work both times. Adding a client or editing contact details needs Add and Edit Clients. | — | — |  |  |
| UAT-T02 | With only **Manage Client Packages** on, add a package assigned to you. Try deactivating and reactivating it. Compare a package assigned to another Trainer. | Only your permitted package can change. Its assigned Trainer stays the same. You cannot change another Trainer’s package or the catalogue. | — | — |  |  |
| UAT-019 | In **Packages**, try 0, 366 and a fractional session count. Check templates for 12, 24 and 36 sessions. Deactivate one, then reactivate it. | Invalid counts are rejected. The standard lengths are 90, 180 and 270 days. Inactive templates disappear from new purchases. Existing purchases keep their terms. |  |  | — |  |
| UAT-020 | In a client’s **Package** tab add a 90-day package. Try today, yesterday and a future Monday under **Available from**. Choose Wednesday that week. Go back, review, cancel, then repeat and confirm. | Only a future date is accepted. Monday stays selected. Wednesday is day one of the 90 days. Postponing the first booking later does not move the agreed dates. Cancel creates nothing. |  |  | — |  |
| UAT-021 | Check a client with a future package before and on its start date in Singapore. Open the Package tab twice. Compare an inactive package. | The scheduled package starts once. An inactive package stays inactive. Existing bookings and used credits are unchanged. |  |  | — |  |

## Health notes and assessments

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-022 | Open a couple’s **Health & Assessments**. Tap the second person’s reminder. Use the dropdown to switch people, save different answers and export each person’s forms. | The reminder selects the right person. Answers and exported files stay separate. Completing one person’s forms leaves the other’s progress alone. |  |  | — |  |
| UAT-023 | On an assigned client, save a draft, complete it and confirm. Ask the Owner to turn off **Manage Health Forms** and leave **Add and Edit Clients** on. | Saved forms remain readable. Edit, Resume Draft, Complete, Import and Export are hidden. Contact editing remains separate. | — | — |  |  |
| UAT-024 | Save a partly answered form as a draft. Reopen it, finish the answers, choose **Complete** and cancel the confirmation. Repeat and confirm twice quickly. | Cancel keeps your answers in the form. Confirm shows progress in one button. The form completes once and its reminder clears. |  |  | — |  |
| UAT-025 | Enter zero, leave an optional box unticked and try a required field blank. Try an invalid date and a very long answer. Correct the errors. Try a saved hurdle checklist with all options unticked. | Zero and unticked choices stay as entered. Missing or invalid required answers are identified. The saved checklist can keep all its options unticked. |  |  | — |  |
| UAT-026 | Edit a completed form. Change one answer and cancel. Repeat and save. Switch to another person and return. | Cancel preserves the earlier answer. Save changes only the intended answer for the selected person. |  |  | — |  |
| UAT-027 | Open an inactive client’s health notes and forms. Compare an older saved form with the current version. | You can inspect permitted history. Inactive records cannot be changed. Older answers are not mixed into another form. |  |  | — |  |
| UAT-027 | Open an inactive client still listed in your history. Check notes and try opening the intake forms. | Permitted notes are read-only. Private answers to the 11 intake forms are unavailable. | — | — |  |  |

## Sessions and schedules

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-028 | Open Calendar, choose a date and switch between Weekly and Monthly. Collapse the filters. Open a booking and go back. | The correct date stays selected. There is one clear date range. Sessions line up with the day and time shown. |  |  |  |  |
| UAT-029 | Choose a busy day in Weekly view. Compare current bookings and sessions you conducted before a client changed Trainer. | You see the sessions you are entitled to see. An old session alone does not let you edit the client. | — | — |  |  |
| UAT-030 | Schedule an Open session for a future date and time. Reopen it from the list and Calendar. | The same session has a time and position. No extra booking appears. Its package and used credits stay unchanged. |  |  | — |  |
| UAT-031 | Try moving an unfinished booking to a time when the Trainer or client already has a session. Try an invalid duration and an inactive Trainer. Correct the time and save. | Clashes and invalid details are rejected. An authorised correction keeps package dates, terms and credits unchanged. An Open session needs a future time. |  |  | — |  |
| UAT-032 | Choose **Postpone** on a future booking. Compare the old and new details, cancel, then repeat and confirm. Check a started or completed session too. | Only the confirmed future booking becomes Open. It has no date, time or session number. The other bookings keep their times. |  |  |  |  |
| UAT-033 | Check a Trainer’s future session with **Manage Schedules** off. Have the Owner turn it on. Reopen the session and change its time once. | The Trainer has no Edit or Postpone action while blocked. An allowed change saves directly without a request for approval. |  |  |  |  |
| UAT-034 | Change the Trainer for one future booking. Try a Trainer who is busy, then one who is free. | A clash leaves the booking alone. The available Trainer takes over just that booking. Both Trainers see the correct change. |  |  |  |  |
| UAT-035 | With **Manage Schedules** on, change a future booking’s time and Trainer together. Try a time that has already passed and a busy Trainer. | A valid change saves once. Past times and clashes are rejected. The package Trainer stays the same. | — | — |  |  |
| UAT-036 | With **Manage Schedules** off, check for a new change request. On a past pending request only, have the original Trainer cancel as the manager decides. | No new request is available. Only the original Trainer can cancel the earlier request. One decision stands with no duplicate change or notice. |  |  |  |  |
| UAT-037 | On the client’s **Package** tab choose the pencil beside the Trainer on one package. Try a busy replacement, then an available one. Compare the other packages and past sessions. | A failed selection changes nothing. A successful transfer moves only that package and its eligible upcoming sessions. Other bookings, past sessions and credits stay the same. |  |  | — |  |
| UAT-038 | Move a future booking by hand. Edit the client’s fixed weekly schedule. Review the affected sessions, cancel and repeat. Confirm and compare the next bookings. | The review includes the manually moved session. Only the eligible upcoming bookings for that package move. A separate package is unchanged. |  |  |  |  |
| UAT-039 | Open a client with an older weekly schedule. Try a time that clashes with another booking, then a time that fits. Check the start and end times shown. | The app does not move only part of the schedule. If it cannot match a booking safely, the change is rejected. Valid times preserve the intended length. |  |  | — |  |
| UAT-040 | Have a manager change the Trainer and time together. Read the message on each affected account and follow its available links. | The change is explained in a single message per recipient. Previous and new details are clear where permitted. An old link cannot restore lost access. Booking changes have no Undo. |  |  |  |  |

## Exercise plans and signing

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-041 | Open **Exercise Plan**. Add a library exercise and one of your own, change their order and save. Remove both. Cancel once, then confirm and reopen the session. | The saved order is correct. Cancel keeps the saved plan. Clearing it brings back **Start Plan**. Earlier results and recordings stay intact. No credit is used. |  |  |  |  |
| UAT-042 | On a later session, tap **Previous Plan**. Compare the preview with the last earlier day that has a plan. Cancel, then repeat and confirm. | Only the exercises copy across. The original recordings stay with their session. Empty plans and sessions without a date are skipped. |  |  |  |  |
| UAT-043 | Look for a previous plan on a client’s first session and again when the only other plan is from the same day. | Neither session offers an unsuitable plan. Your current work stays in place. |  |  |  |  |
| UAT-044 | Save a comment in **Personal Notes**. Reopen it and compare the client’s summary and PDF. | The comment stays private. Results, signatures, credits and pay stay the same. |  |  |  |  |
| UAT-045 | Save a comment on a session with planned exercises but no results. Compare **Progress** for an attended session with recorded results and a no-show. | Targets and comments do not count as results. Only actual results from signed, attended sessions for that package appear. |  |  |  |  |
| UAT-046 | In **Client-Facing Summary**, try an empty entry and one over the limit. Save a short message, change it and open the summary again. | The app explains invalid entries. The saved text appears in the summary. Exercise results and credits stay the same. |  |  |  |  |
| UAT-047 | Open your scheduled session before the start and again when it starts. Have the test client enter a name and sign. Open **Trainer Sign**, sign and cancel. Repeat and tap **Complete Session** once. | Signing starts at the booked time and remains available afterwards. Cancel uses no credit. Completion uses one. Each eye opens the right signature. | — | — |  |  |
| UAT-047 | View the booking before it starts and when it starts. Have the assigned Trainer and test client sign. Open each eye beside the signatures after completion. | Signing is unavailable before the start. You cannot sign for the Trainer. **Completed** appears with one credit used. Each eye opens only that person’s signature. |  |  | — |  |
| UAT-048 | Have the assigned Trainer sign a **Late / No-show** session. Check the summary, then use **Correct** on the Client row. Cancel once, then save the client’s signature. Open both eyes. | The first summary omits duration and exercises. Correction shows attendance and keeps the original Trainer signature, reason and time. It uses no extra credit. You cannot switch back to a no-show. |  |  |  |  |
| UAT-049 | Check the renewal notice when a package reaches two sessions left. Check a two-session package with one left and a one-session package with none left. Compare a client with another usable package. | The package Trainer and eligible managers get one reminder at the right point. A correction does not send another. Another usable package prevents the reminder. |  |  |  |  |
| UAT-050 | Reopen a finished or cancelled session you covered, then check a session on an inactive package or client. Look for ways to change the booking, summary or video. | Only permitted history opens. Locked sessions stay read-only. Past cover alone no longer opens the full client profile. |  |  |  |  |
| UAT-051 | Open **Export Summary** with three recordings. Select the PDF and videos, untick one video while preparing, then tap **Share files**. Cancel. Try an empty selection. | The sharing options show one PDF and two separate videos in plan order. Cancelling sends nothing. With nothing selected you cannot share. If a clip is unavailable, the app explains what happened. |  |  |  |  |

## Deactivation and reactivation

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-052 | Choose a test client with one active and one inactive package. Open **Deactivate**, cancel, then repeat and confirm. Ask the assigned Trainer to check the client. | Cancel leaves the client active. Confirm makes the client and the active package inactive. History and credits remain. Editing is blocked. |  |  | — |  |
| UAT-053 | Reactivate that same client after reviewing the schedule. Open **Package** and compare the two packages. | Only the package made inactive with the client returns. The other stays inactive. Dates and used credits match. Previously deleted sessions stay deleted. |  |  | — |  |
| UAT-054 | Deactivate one package without deleting sessions. Review it, reactivate it and check the other packages and past sessions. | Only that package changes. If the bookings clash, it stays inactive. Dates, used credits and history are unchanged. Deactivation alone has no Undo. |  |  | — |  |
| UAT-055 | On an inactive test package open **Delete Upcoming Sessions**. Check which sessions are listed. Cancel, then repeat and confirm. | Only eligible upcoming and Open sessions disappear. Completed, cancelled and signed sessions stay in history. Credits do not change. |  |  | — |  |
| UAT-056 | Open the deletion message within 24 hours and tap **Undo**. Check the bookings and package. Compare an expired message or a booking time that is now taken. | Undo restores the whole group and leaves the package inactive. If it is too late or a booking cannot be restored, none return. |  |  | — |  |
| UAT-057 | Open Deactivate Trainer for a test account with several bookings. Open the first dropdown. Choose Assign Later. Select replacements on the other rows and confirm. | Assign Later is first. The red instruction disappears after the first choice. Confirm stays unavailable until each row has a choice. Only selected bookings move to replacements. The package Trainer stays the same. |  |  | — |  |
| UAT-058 | Ask the deactivated Trainer to try opening the app and signing in. Reactivate that Trainer and ask them to sign in again. | Their old sign-in no longer works. After reactivation they need to sign in again. Replacements keep their sessions. Deferred sessions still need a Trainer. |  |  | — |  |
| UAT-058 | Do this last with a manager. While you are signed in, have them deactivate your test account. Try Back and Sign in. Once reactivated, sign in again. | Private pages close. You cannot return until the account is active and you sign in again. Sessions handed to someone else stay with them. | — | — |  |  |

## Messages and reminders

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-059 | Filter **Messages**. Open an unread message, close it, then mark it unread. Compare with a second recipient. Tap an available session link. Check reminders on the home screen. | Only your own read status changes. The link opens the right booking. The home screen shows up to three reminders and the full count. |  |  |  |  |
| UAT-060 | Read a renewal reminder, then dismiss it where offered. Open **All** and compare it with a different reminder. | Reading alone keeps the reminder. After dismissal the grey status appears in the list and message. Other reminders stay as they were. |  |  |  |  |
| UAT-061 | Deactivate a package and choose to delete its upcoming sessions at the same time. Within 24 hours, open its one message and tap **Undo**. | One Undo reactivates the package and restores all those sessions together. A clash leaves both unchanged. |  |  | — |  |
| UAT-061 | Open the notice for a package where a manager deleted your upcoming sessions. | You can see what changed. There is no Undo for you. | — | — |  |  |
| UAT-062 | Postpone a booking and give it a new date. Save a recording, exercise results and a client summary. Open WhatsApp and return. Complete the session with the assigned Trainer. | Booking changes and completion have notices. Saving a clip, results or summary and opening WhatsApp are quiet. None of these messages has Undo. |  |  |  |  |

## Content and pay

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-063 | Open **Management**, then **Content Management**. Tap **+** beside Content. Add a test title, key and text. Cancel once, then confirm. Edit the saved entry and reopen it. | Cancel creates nothing. One new row is highlighted. Your latest saved text appears when you reopen it. |  |  | — |  |
| UAT-063 | Look in the menu for **Content Management**. | You cannot add or edit content. | — | — |  |  |
| UAT-064 | In **Remuneration**, filter by year, month and Current or Closed. Open a cycle, then a Trainer, then go Back twice. | The filters use the cycle end date and stay selected. The list shows dates and status. Counts and the eye for amounts are inside the cycle. |  | — | — |  |
| UAT-064 | Look for **Remuneration** with the permission off. After the Owner enables **Manage Remuneration**, sign in again, filter by month and open a Trainer’s breakdown. | Without permission you cannot see pay or approve it. With permission you can review and approve pay. Editing Trainer rates is a separate permission. | — |  | — |  |
| UAT-064 | Filter **Remuneration** by year, month and Current or Closed. Expand a cycle and check the sessions behind your own total. | Only your own amounts are available. You cannot approve pay or see another Trainer’s pay. | — | — |  |  |
| UAT-065 | Check weekday sessions starting at 06:30, 08:30, 18:00 and 20:30, a weekend session and a no-show. Compare the 15th and 16th. | The first and third weekday times and weekends use peak rates. The other two use off-peak rates. A no-show pays the full rate with no attended minutes. A new cycle starts on the 16th. |  | — | — |  |
| UAT-066 | Open a cycle when the last eligible session is complete. Approve one Trainer. Check the names and totals under **Approve All**, cancel, then repeat and confirm. | Ready appears even in a current cycle. The Owner or an Admin with **Manage Remuneration** can approve. Only the reviewed amounts are approved, once each. |  | — | — |  |
| PAY-01 | While you review **Approve All**, have another authorised manager approve one of the listed Trainers. Now confirm your earlier list. | The app asks you to review the changed list. No other Trainer in the old list is approved. The first approval stands. |  |  | — |  |

## Reports, Exercise Library and recordings

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-067 | Open **Progress** for two packages. Change exercise, filter and page. Go back, then expand another chart. | One chart opens at a time. Your choices stay in place. Results stay with the right package. |  |  |  |  |
| UAT-068 | Open a package in **Progress** and another in **Past Progress**. Choose **Share** for each and check the client, package and exercises. | Each PDF contains the selected package’s recorded exercises. Only people allowed to share see Share. |  |  |  |  |
| UAT-069 | Tap **Share** on a progress report. Cancel once. Repeat and check the PDF offered. If sharing is unavailable, tap **Open PDF** when offered. | Cancel sends nothing. The PDF matches this client and package. There is no separate email or download action in Progress. |  |  |  |  |
| UAT-070 | Close the sharing options. Leave the client and return to **Progress** and **Past Progress**. | Sharing does not open again on its own. Neither section shows a list of previous shares. |  |  |  |  |
| UAT-071 | Open **Exercise Library**. Try a duplicate name, a name over 180 characters and a description over 2,000 characters. Add a valid entry. Find it in the exercise picker. | Invalid entries are explained. Active exercises appear with the same spelling in the library and plan. When editing is unavailable you can still browse. |  |  | — |  |
| UAT-071 | Browse **Exercise Library**. Search for an active exercise in the session plan and select it. Look for actions to add or change library entries. | Active entries can be used in the plan. You cannot change the library. | — | — |  |  |
| UAT-072 | Attach a test photo or video to an exercise. Try an empty file, an unsupported file and one larger than 50 MB. Reopen the saved exercise. | Invalid files are rejected. Only the chosen valid attachment opens. |  |  | — |  |
| UAT-073 | Have a manager replace a library attachment and then remove it. Open the exercise again after each change. | The new file replaces the earlier one. A removed file cannot be opened again. |  |  |  |  |
| UAT-074 | On a test session tap the camera. Try **Record** and cancel. Record again, stop manually, then try a full minute on another exercise. Try **Attach** with a short test clip. | Recording stops by one minute. Saving shows progress until the tick appears. Reopen the saved clip. You see **Available until** and permitted controls without a brief Record or Attach button. |  |  |  |  |
| UAT-075 | Play a saved clip. Compare the time bar with the clip length. If the seven days end while it is open, finish watching, close it and try opening it again. | Playback and the time bar agree. The open clip can finish. An expired clip cannot reopen. Missing clips show a clear explanation. |  |  |  |  |

## Field validation and interrupted actions

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-076 | Open one test client on an Owner’s and an Admin’s device. Edit the same details. Save on the first device, then confirm the older edit. Repeat for a plan and a schedule. | The first change stays. The second popup closes. A single banner explains the change and the unsaved edits. The latest saved details appear. |  |  | — |  |
| UAT-077 | Keep an edit open while another person saves a change. While the health forms are opening, start editing Remarks. Cancel and open the record again. | A change in the background cannot replace your typing. Cancel returns you to the latest saved details. An old edit cannot overwrite them. |  |  |  |  |
| UAT-078 | Ask a manager to change the Trainer or deactivate the test record while the Trainer is editing. Try saving the old change. Use the app’s Back arrow. | The old change fails. A person who has lost access cannot get the private details back by going Back. |  |  |  |  |
| UAT-079 | Before tapping Confirm, switch apps and come back. While the app checks your details, tap Cancel. Open another confirmation. Repeat when the connection returns. | Confirm waits. Cancel still works and keeps the form. A dismissed popup stays closed. The second popup waits for its own decision. Nothing saves on its own. |  |  |  |  |
| UAT-080 | If a reply is delayed after Confirm, watch the original button. Check the list, credit balance or amount once the app finishes. Repeat where possible for staff, clients, plans, videos and pay. | One spinner stays on the button. No second button or early success appears. A confirmed change appears once. If the result remains unclear, one banner says so after up to ten seconds of checks. |  |  |  |  |
| UAT-081 | If the app says the change failed, check the record. Correct the problem and use the same action again. Tap twice quickly. | The failed change is absent. The new attempt is saved at most once. There is no extra notice or credit used. |  |  |  |  |
| UAT-082 | If the app cannot confirm a save, wait until you can leave. Return to the same item. Use the same action to check the result. | Leaving does not cancel the submitted change. The app checks the first result without silently making a second change. New details cannot replace an unresolved save. |  |  |  |  |
| UAT-083 | If a banner says the change was saved but the latest details could not be shown, go back to the list. Reopen the same record when connected. | The banner makes it clear the save succeeded. The saved change appears once. You do not need to save again. |  |  |  |  |
| UAT-084 | If the connection drops while editing notes, leave the form open. Compare returning on the same account with signing out. | Your entries stay private. Only the same sign-in can show the unsaved work. Another user never sees it. |  |  |  |  |
| UAT-085 | While a page is still opening, sign out if available. Sign in with a different test account. | The earlier account’s details, errors and popups never appear for the next person. |  |  |  |  |
| UAT-086 | After an interruption, reopen a completed save. Check another action that was interrupted before it finished. | The completed change stays saved. You see no duplicate or partly applied change. Leave an uncertain result unmarked until you know what happened. |  |  |  |  |

## Moving around the app

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UAT-087 | With a keyboard, move between menu choices, dates, suggestions, required fields and buttons. Open a popup and go back to the form. | You can see which control is selected. Unavailable actions stay unavailable. The focus returns to the right place. |  |  |  |  |
| UAT-088 | On a phone and iPad edit a client, a weekly schedule and a plan. Scroll with the keyboard open. Sign, record and share using a test booking. | All fields, dates, files and buttons stay reachable. No missing entries or unexpected exits. |  |  |  |  |
| UAT-089 | Turn the phone and iPad with an edit open. On the iPad use the app upright if it turns. Type, switch away, return and turn back. | The phone favours portrait. The iPad favours landscape and still works upright if it turns. Your typing remains. No rotation notice blocks the form. |  |  |  |  |
| UAT-090 | Filter a long list. Change pages, open a record and tap the app’s Back arrow. Switch apps and return. Expand different menu sections. | The page, order, filters and counts agree. Only one menu section expands at a time. |  |  |  |  |
| UAT-091 | Open the same list twice. Try a review, save, PDF and video. Note any delay in seconds and whether you could still use the app. | The current step is clear. Existing details stay still. A delay does not produce two actions. |  |  |  |  |
| UAT-092 | After signing out, try Back and open the app again. If the device is offline, try the same steps. | No saved page, recording or private detail is accessible while signed out. |  |  |  |  |
| UAT-093 | Open an Admin’s Permissions. Expand each group. Check the four Danger Zone choices. Change one control and reopen it. Cancel deactivation once, then deactivate and reactivate a test Admin. | Nine controls start on. Both Library & Content and all four Danger Zone choices start off. The settings work independently. A reactivated Admin signs in again. |  | — | — |  |
| UAT-093 | Open Content Management with **Manage Content** off. Ask the Owner to enable it. Open the page again and add a test entry. | You can read without making changes when it is off. With permission, one confirmed entry appears without an approval request. | — |  | — |  |

## Account changes

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| LIVE-01 | Use the test invitation to sign in. Follow the authenticator, password recovery and login email steps. Sign in again after each completed change. | Only the intended test inbox receives each email. Current details work. Old or expired codes do not. |  |  |  |  |
| LIVE-02 | Invite a new test staff member. Have them finish setup once. Compare an expired invitation if you have one. | Only the current invitation starts setup. The first sign-in needs just one authenticator entry. |  | — | — |  |
| SEC-01 | Verify the person first. In an Admin’s or Trainer’s **Security** tab, cancel Reset. Try a used code, then your own fresh code. | Only the confirmed reset works. The person is signed out and receives a security email. They set up one replacement entry. |  | — | — |  |
| SEC-02 | Tap the shield on a new staff profile before and after setup. Check it again after a reset and after the next sign-in. | The shield explains its status in a banner. Amber means setup is pending and Reset is unavailable. Green means the authenticator is ready. |  | — | — |  |
| SEC-03 | Try Sign Out from your profile, from daily verification and while editing. In both light and dark modes choose Cancel once. | One prompt appears. Cancel on the left keeps your work. Sign Out on the right is white in dark mode and dark in light mode. |  | — | — |  |
| LIVE-03 | Only after an arranged test Owner recovery, sign in and set up the new authenticator. | Old access ends. No Admin or Trainer can reset the Owner. |  | — | — |  |
| LIVE-03 | Ask the Owner to reset the test account after verifying you. Sign in and register one replacement. Try it at daily verification too. | Your old sign-in ends. One security email arrives. One new authenticator entry works for both checks. | — |  |  |  |
| LIVE-04 | With test addresses, book a couple for tomorrow. Before 6 pm Singapore time, change the Trainer and time. Postpone a separate booking. Check the evening reminders. | Each person receives just their own reminder with the new time and Trainer. There is no reminder for the postponed booking. |  | — | — |  |
| LIVE-05 | After the Owner grants only **Reset Trainer Authenticators** in Danger Zone, sign in again. Verify the test Trainer. Use your own code to reset their authenticator. | You can reset a Trainer only. Their old sign-in ends. The shield stays amber until setup. Rate, pay and permission editing remain unavailable. | — |  | — |  |
| LIVE-06 | Open a Trainer’s reset confirmation. Have the Owner turn off your reset permission before you finish. | The old confirmation cannot reset the Trainer. When you sign in again, Security is hidden. The Trainer can still sign in. | — |  | — |  |

## Display and message controls

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| UI-AUTH-01 | At sign-in, try a wrong code and then use a current one. Tap Verify once. | A single banner explains an error. The code field is available again. During verification you see one loading symbol. |  |  |  |  |
| UI-BODY-01 | Open a record for the first time. Prepare a report and another permitted export. | The header stays in place. Progress appears where you started the task. Preparing a file does not say it was sent. |  |  |  |  |
| UI-MSG-01 | Flag an unread message. Switch between All, Unread and Read. Open and close the message, then choose **Mark as Unread**. | Flagging pins the message without opening it. Closing normally marks it read. Your explicit choice to leave it unread is kept. | — |  |  |  |
| UI-DASH-01 | Open the app on Dashboard. Open Clients, tap Home, switch apps and return. Repeat with Reduce Motion turned on. | The full name starts below “Welcome back,” and stays clear of the buttons. Only the first opening slides in from the right. The top bar stays still. With Reduce Motion, nothing slides. |  |  |  |  |
| UI-ASSIGN-01 | Find a booking with no free replacement. Open its Trainer dropdown during deactivation. Check the other pages and return. | The field opens with only Assign Later selected. Choices on the other pages stay in place. |  |  | — |  |
| UI-ASSIGN-02 | Compare a dated session needing a Trainer, an Open session and one missing both. Check Sessions, Calendar and the client’s sessions. | Either gap gives a blue outline. Amber text marks each missing detail. Dated sessions keep their slot and pass into History in date order. Undated ones stay first in Upcoming. |  |  | — |  |
| UI-ASSIGN-03 | Open a deferred session. Tap Edit, select a Trainer, add any missing time, save and confirm. Check the session again. | No Trainer link or sign-off before assignment. Edit has no Assign Later option. Once both details are set, the outline disappears. The plan and credits are unchanged. |  |  | — |  |
| UI-LISTS-01 | Find a client with incomplete health forms and a Trainer awaiting first sign-in. Check both main lists and the Trainer’s Assigned Clients tab. Open the client profile. | Pending sits beside each name in the main lists, centred even when a name wraps. Assigned Clients omits Pending and keeps the client selectable. The client profile shows what is missing. |  |  | — |  |
| UI-LOAD-01 | Open an unfamiliar page, then leave and return. Compare the same actions on a device already set to reduce motion. | The headings remain visible. Only missing values show loading. Saved details stay visible. Reduced motion keeps the indicator still. | — |  |  |  |
| UI-PKG-01 | Create a template with 47 days of validity. Add it to a test client. Change the template and reopen the client’s package. | The confirmation shows 47 days. The original purchase keeps its 47 days. | — |  | — |  |
| UI-CLIENT-01 | Open Add Client on a phone and iPad. Compare the client’s and emergency contact’s name and phone fields. | Matching fields use equal widths. Relationship follows the emergency phone number. | — |  | — |  |

## Owner and Trainer walkthrough

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| WALK-01 | As Owner, add one test Trainer with rates and hours. Check Pending before sign-in. As Trainer, finish setup once and check the hours. | First Sign-in clears. The Trainer can use their own profile. Any other unfinished step is still shown. |  | — |  |  |
| WALK-02 | As Owner, add a package template, a client and their first package. As Trainer, open the assignment message and the client. Add a second client yourself. | The first client, package and sessions agree on both accounts. The Owner receives a notice about the second client. |  | — |  |  |
| WALK-03 | Use a booking whose start time has arrived. Note its balance. Plan an exercise, save a clip, sign with the test client and complete. As Owner open the same session and its pay cycle. | One credit and one pay entry. The Owner can play the clip. Personal Notes are absent from the summary. |  | — |  |  |
| WALK-04 | Share the summary with the clip to a test recipient. Open both received files on a second device. Compare with the original session. | One readable PDF and one playable video arrive together. The exercise, time bar and captions match. The PDF contains no recording links. |  | — |  |  |

## Shared rule checks

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| SAVE-01 | Open Edit, change a value and put it back. Leave. Repeat with a real change and tap Save. | No change means no save and no warning. A changed form saves once. A confirmation appears only where that action normally uses one. |  |  |  |  |
| SAVE-02 | Open the final confirmation before submitting. Cancel, review your entries, then confirm. Tap again quickly. Try Back, the background, Cancel and × while it saves. | Cancel before submission keeps the entries. During saving only the confirmed button shows progress. The page stays still. When ready the popup closes, the updated page appears and one banner reports the result. |  |  |  |  |
| SAVE-03 | Start with a search and filters. Create a record that belongs on a later page. Repeat for each available Admin, Trainer, client, client package, package template, exercise and content entry. | Search and filters clear. Sorting is unchanged. The right page opens with all four sides of the new row outlined. No extra success popup appears. Client packages open on the client’s Package tab. |  |  |  |  |
| SAVE-04 | Before Confirm, switch away and back. If the check cannot finish, try Cancel. Repeat after the connection comes back while another app is open. | The confirmation stays open until you decide. Confirm waits for the check to finish successfully. Cancel always works before submission. A return never resubmits. |  |  |  |  |
| SAVE-05 | Start a permitted change. Have the Owner turn off only that editing permission while you review. Submit if still offered. Repeat when you lose all viewing access. | A change you no longer have permission to make is refused. The app explains the result. A permitted record stays readable. A private screen closes immediately if viewing access ends. |  |  |  |  |
| SAVE-06 | Ask a colleague to save a different field on the same record before your confirmation. Repeat with a change to a different client. | A changed record rejects the older submission with one banner. It cannot overwrite the first change. An unrelated client’s edit does not discard your work. |  |  |  |  |
| SAVE-07 | If a Content creation cannot be confirmed, wait for checking to end. When available, cancel and leave. On the same account open Content + again. Do not create another entry. | If the first save is confirmed, the list shows one highlighted entry and one success banner. An unknown result never claims success. |  |  | — |  |
| SAVE-08 | If an edit to Content is interrupted, reopen the same entry. Compare with a newer title saved by another authorised person. | The earlier change is checked once more. A newer title remains visible. No additional entry or extra Save button appears. |  |  | — |  |
| STAFF-01 | While an Admin edits a Trainer, return from another app. Check the entered phone number. Have the Owner remove **Add and Edit Trainers** before saving. | Typing survives a temporary check. Losing permission blocks the edit and login email change. An outdated form cannot save. |  |  | — |  |
| STAFF-02 | Change an Admin’s email with the pencil. Test finishing it yourself and, in a separate change, let the affected Admin enter the code. | Either can finish. The old address works until verification. Only the affected Admin needs to sign in again. |  | — | — |  |
| STAFF-03 | Open Assigned Clients for a Trainer with two packages for one client. Then open that client and choose Package. | One client row with Individual or Couple. The packages appear inside the client. A client’s different Trainers are listed separately. |  |  | — |  |
| STAFF-04 | Try adding a client with only **Add and Edit Clients**, then with only **Manage Client Packages**. If package access changes before the last review, check the first step. | The first setting allows contact details only. The second allows eligible purchases for existing clients only. Both are needed for Add package now. Losing package access alone keeps contact entries. | — |  |  |  |
| STAFF-05 | As an Admin without **Add and Edit Trainers**, look for the email pencil. Enable it alone, open a change, then cancel. Repeat with **Manage Trainer Permissions** only. | Email changes require Add and Edit Trainers. Managing permissions alone does not allow changing an address. |  |  | — |  |

## Session cover

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| COVER-01 | Trainer A keeps the package. Give one booking to B. As both Trainers open Sessions, Calendar and Session Overview and tap the purple person with the curved arrow. | Both see the same explanation. A sees the booking read-only, including under Upcoming Sessions. B can run this session. Other bookings stay with A. |  |  |  |  |
| COVER-02 | As B with cover only, tap the client’s name. Open forms, notes, progress and packages. Look for edit, import, export or deactivation actions. | The full profile is temporarily readable. Cover alone cannot change the client, forms, notes or package, deactivate anything or share private files from the client profile. |  |  |  |  |
| COVER-03 | Before completion have B pass that session to C. As B try Back, Sessions, Calendar and the previous message. Check A’s and C’s messages and alerts. | B loses that booking and temporary profile access. Old links grant nothing. C now covers it. A retains oversight and receives the change once, with an alert when enabled. |  |  |  |  |
| COVER-04 | Complete a cover session as B. Repeat with another booking cancelled before the start. Check the last cover booking and any remaining separate assignment. | The Trainer who conducted the session keeps read-only history. Ended cover grants no further profile access. Separate assignments remain valid. |  |  |  |  |
| COVER-05 | Give B a separate package starting next week for the same client. While covering A, let B edit permitted contact details and forms and open both packages. | B keeps independently granted rights. Only B’s own eligible package can be changed. A’s package stays read-only. Coaching notes wait for B’s own package to start. |  |  |  |  |
| COVER-06 | If B’s own package starts with a contact edit open, finish the edit and check both packages. | A valid contact edit survives the start date. Notes follow B’s own active package and remaining credits. Cover does not grant extra rights over A’s package. |  |  |  |  |

## Forms and file sharing

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| FILE-01 | Open a single form and export it. From the person’s list export all eleven. Open each saved PDF, type into an answer and save a copy with the same name. | The right person and answers appear. Identity fields stay fixed. The answer remains editable in a reader that supports filling forms. |  |  |  |  |
| FILE-02 | Import one returned PDF, then a group from the same person. Include a previously completed form and one cleared answer. Compare the other partner’s forms. | Only selected forms return to Draft. Blank answers replace existing ones. Other forms and the other person stay unchanged. Earlier answers remain in history. |  |  |  |  |
| FILE-03 | Try a renamed copy, a scan, duplicate PDFs, the other partner’s file and a form that can no longer be changed. Include one valid form in each group. | The app explains which selection cannot be used. The group is not partly imported. |  |  |  |  |
| FILE-04 | On the Samsung phone and iPad, open Share and Import. Cancel the file picker, reopen, switch apps and return. Complete a form and confirm an import. | The picker opens from the tap. The current list stays visible throughout. Only the active button shows progress. No flash or second prompt. |  |  |  |  |
| FILE-05 | Compare a session PDF before and after signing. Try an empty plan, a no-show, a correction and custom summary text. Prepare two or three videos and note the time. | Planned exercises becomes Exercises completed. A no-show omits duration and exercises. A correction restores them. Custom text stays. The PDF and selected videos are separate files. |  |  |  |  |
| FILE-06 | Open a saved clip on another permitted account after a Trainer records it. Try a 55-second recording and an attached clip. Cancel recording, then open it again. | A current save shows progress. The saved view opens without briefly offering new recording controls. Back and reopening the app are unnecessary. A failed clip explains the problem. |  |  |  |  |
| FILE-07 | While a clip is opening, have the manager withdraw viewing access. Compare with a clip already playing when its seven days end. | Lost access prevents viewing. Only ordinary expiry allows a preview already open to finish. Reopening an expired clip is blocked. |  |  |  |  |
| FILE-08 | On a client with a long history, compare the chart and shared report. Switch packages during preparation and return from sharing. | The full report belongs to the selected package. Old results never replace the new choice. A completed share never reopens by itself. |  |  |  |  |

## Calendar and in-app banners

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| VIEW-01 | Open Monthly on both roles. Pick a day with several bookings. Switch to Weekly and compare the dates, counts and session times. | The week starts Monday. Day counts match bookings. The Trainer sees their own sessions. The chosen date stays selected. |  |  |  |  |
| VIEW-02 | In Sessions compare Upcoming, History and All periods. Filter by date, search and Not completed. Open a booking and tap the Client and Trainer rows. | Open bookings come first where included. Upcoming is earliest first and History most recent first. Allowed rows open the correct record across their full width. |  |  |  |  |
| VIEW-03 | Open a client and Trainer with incomplete steps. Tap each available reminder. Check a long name on a phone and iPad. Compare the session list, calendar and overview. | The reminder opens the relevant step. Text remains legible. An incomplete intake alone does not prevent session work for an otherwise eligible client. |  |  |  |  |
| VIEW-04 | After a save, press and hold the banner. Release it. Open a new message from its banner. Compare the message with the changed details. | Holding pauses dismissal. Each message says what changed. Permitted links open the right record. One save with several changes produces one message per recipient. |  |  |  |  |
| VIEW-05 | Try differently spaced names in search. Open a row by its name, date and empty space. Tap the flag separately. Switch between light and dark mode and open a date picker. | Equivalent names find the same people. The row opens once. Flagging alone does not open it. Ordinary dates are easy to distinguish from the selected day. |  |  |  |  |
| VIEW-06 | Where allowed, open a purchased package and a catalogue template for the first time. Try a client without a current package. | On the client’s Package tab the bin stays disabled until details are ready. It disappears without a current purchase. The catalogue template reserves empty space while checking. |  |  |  |  |
| VIEW-07 | On an iPad open Add Client, Trainer, Admin or Package. Type, switch fields, use the date picker, scroll and tap outside. Tap ×, stay once and then leave. | Only × asks about leaving. Stay keeps the entries. Leaving discards them. The app keeps you signed in. |  |  |  |  |
| VIEW-08 | Try a blank name, a very long couple’s name, an invalid phone, a birthday typed as 26101990 and an end time before the start. Correct each field. | Errors stay with the relevant field. Valid dates show day, month and year. Selected menus stay in reach above the keyboard. |  |  |  |  |
| VIEW-09 | Change pages while a list is opening. Return to the earlier page. Open Messages with the menu open and closed. Switch between records with missing details. | No earlier name or private value appears on a different record. Visible rows stay still while the app checks them. Text and buttons remain reachable. |  |  |  |  |

## Notifications and pay

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| ALERT-01 | Tap the profile icon and enable notifications on a test device. Have a Trainer add a client, then a package for an existing client. Compare Messages with the alerts. | The Owner and Admins get the client message. Adding only a package names its creator. The assigned Trainer sees their relevant work. The person saving gets no duplicate alert. |  |  |  |  |
| ALERT-02 | Record completion, Late / No-show and correction on test bookings. Compare the Owner and Admin inboxes and opted-in devices. | Each event has its own clear wording. No separate alerts appear for recordings, results or summary edits. Links respect each person’s access. |  |  |  |  |
| ALERT-03 | Open a client appointment reminder, welcome email and completion email in the test inbox. Compare times, names and package balance with the app. | OneFitfinity is named consistently. The selected person gets the right details. A correction never charges a second session. No progress report email is sent. |  |  |  |  |
| PAY-02 | Open Approve All while details are loading. Cancel and hide amounts. After approval, finish the last booking for another Trainer in that cycle. | The popup blocks the background. Confirm waits for the amounts. Hidden amounts stay hidden. The newly ready Trainer can be approved without approving anyone twice. |  |  | — |  |

## Returning to the app

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| RETURN-01 | Leave OneFitfinity in the background for at least 30 minutes. Return and wait for the page. If an update is offered, apply it. Begin Add Trainer as a manager, enter details, tap × and leave. | Returning alone does not ask for a password. Leaving the form keeps the same account. An expired sign-in or required daily code is explained separately. |  |  |  |  |
| RETURN-02 | When an update is offered, tap it during a form, an open popup or a save. Finish the task. Repeat when the app is idle. | One message says what is still open. Work remains in place. The update continues when safe without a second tap. |  |  |  |  |
| RETURN-03 | If the installed app opens without a connection, wait for service to return. Check planned maintenance separately if it occurs. | The app checks the connection automatically. Maintenance has a gear and a clear explanation. Once available, the app continues without manual action. |  |  |  |  |
| RETURN-04 | Finish a permitted edit. Revisit the list, record and session page. Go to the next page and back. Switch accounts during a wait if offered. | Reopened details agree with the saved record. Pending work from a previous account cannot show names, warnings or buttons to the next person. |  |  |  |  |
| RETURN-05 | In the profile menu start App diagnostics. Switch away, return and stop it. Clear it when finished. | The app records the return, without passwords, codes or private files. Clearing removes the saved report. |  |  |  |  |

## Two Home Screen apps on one physical iPad

| Case | What to do | What to check | Owner | Admin | Trainer | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| IPAD-01 | With two OneFitfinity icons already on the iPad, sign in as Owner in one and Trainer in the other. Switch between the icons. Check the name and role in each. | Record whether each icon keeps its own account. Stop if opening one changes the account in the other. |  | — |  |  |
| IPAD-02 | If the accounts stay separate, check a message for each. Sign out of just one copy. Reopen both. Repeat in the other order. | Each alert opens the intended account only. Signing out of one leaves the other as it was. Record what the iPad actually does. |  | — |  |  |
