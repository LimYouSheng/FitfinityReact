# OneFitfinity business rule inventory

*Documentation review · 30 December 2026, 08:50 SGT*

Use this index to trace a report to the [agreed behaviour](business-rules.md), the [responsible code](code-owners/index.md#11-business-rule-to-owner-index) and a check that could settle it. The report column describes the original concern. The check column describes the expected result. Only the business rules define policy.

**How to review a fix.** Compare what the user can see and do, what the API accepts and what was saved or delivered with the agreed rule and the approved Oracle where applicable. Accept any implementation that satisfies those outcomes. A different helper, internal sequence or old test expectation alone is insufficient evidence of a defect. When a rule is broken, check every applicable workflow and add regression coverage for the shared behaviour. Record missing evidence separately.

## What changed

The [main baseline after #261](https://github.com/LimYouSheng/FitfinityReact/commit/bf5018e8890000ece406ce6f27d91fb6e11553cd) contained BR-001 through BR-066. The deactivation commit `bb73d441` preserved those rules. **BR-067 is the only new numbered rule.** The 12 behaviour categories apply existing decisions across the [screen inventory](business-rules.md#scope-of-the-review). They do not create 12 additional permissions or workflows.

| Decision | Where it belongs |
| --- | --- |
| Disable ordinary Save when the user has made no effective change. Use the same comparison for Leave. | [BR-067](business-rules.md#br-067) |
| Clear destination filters on successful creation. Keep sort, actual page, outline and banner. | [Creation results](business-rules.md#results-and-navigation) under BR-051 |
| Match repeated spacing consistently without changing stored text. | [Search](business-rules.md#search-and-displayed-values) under BR-051 |
| Separate editing rights from visibility. Preserve other grants and let the API decide submitted actions. | [Access](business-rules.md#access-and-identity) under BR-003, BR-004, BR-015 |
| Pause Confirm on return. Reject a stale save. Check the original receipt after a lost reply. | [Return](business-rules.md#return-and-reconnect), [conflicts](business-rules.md#changed-records) and [recovery](business-rules.md#interrupted-actions) under BR-009–011 |
| Apply the existing creation validation pattern. Keep field feedback and protect submission locks. | [Validation](business-rules.md#input-validation) under BR-052 |

## Reading the evidence

The [source history](journey.md#behaviour-review-sources) records 105 original references, including 257.149 in two reviews. That leaves 104 distinct entries. Add 13 supplements through #260, 13 from #261, 40 provisional entries and 109 from rounds 1–19. This gives **279 source entries**, including two explicit cross-references. Slash-separated IDs were reported together. No extra finding is inferred from each ID.

The comparison covered main `bf5018e8`, deactivation `bb73d441` and a separate experimental set of edits. Results below describe the earlier evidence only. No application behaviour is certified by this documentation check. The earlier review used the word “open” for 104 entries, including source inspections and incompatible tests. Do not treat that number as confirmed failures.

| Evidence label | Entries | How to use it |
| --- | ---: | --- |
| Prior main | 131 | Source and earlier history indicate handling on main. Recheck if a change touches the path. |
| Deactivation | 3 | Earlier branch evidence addressed this case. Keep its regression check. |
| Separate trial | 12 | Earlier comparisons showed a difference with experimental edits outside this branch. Reproduce on the chosen baseline before porting any fix. |
| Observed | 1 | The earlier matched comparison recorded a visible discrepancy on the deactivation commit. |
| Mismatch | 78 | An earlier test disagreed with the branch. Verify the assertion against the rule and reproduce the user-visible effect. |
| Mixed | 3 | The same report has both a test mismatch and an incompatible test setup. Separate them before drawing conclusions. |
| Fixture | 6 | The original setup was incompatible. A valid reproduction is needed. |
| Source only | 16 | Code inspection raised a concern. The earlier comparison has no matching execution. |
| Unverified | 21 | Evidence is incomplete or a follow-on case was not isolated. A rule can be clear while proof is missing. |
| No breach shown | 4 | The described behaviour alone does not violate the cited rule. |
| Missing detail | 2 | No recoverable scenario. Keep the ID without assigning a speculative rule. |
| See 261.9 | 1 | C03 repeats the worksheet conflict report. |
| See R13b | 1 | S06 is represented by the narrower ZIP handoff report. |

**Before proposing a code change**, name the applicable rule and reproduce the observable failure against the selected commit. A narrower implementation detail, an extra read or a test expecting a different layout is insufficient. If the same cause affects other screens, test the common behaviour and its legitimate exceptions together. Bring back only decisions for which two materially different user outcomes still satisfy the agreed rules.

For example, the earlier pay comparison on `bb73d441` recorded one submission but two banner insertions in each of eight refusal or uncertain-result cases (R19b). The cached individual refusal also kept the dialog open during a held read (R19c). Three reads in the uncertain batch case did not establish another approval (R19d). These are different claims.

## Numbered rule index

The count is the number of source rows citing the rule, including cross-references. Rows can cite more than one rule. Zero means this inventory did not raise a specific case for that rule. It gives no assurance of correctness or test coverage.

| Rule | Subject | References |
| --- | --- | ---: |
| [BR-001](business-rules.md#br-001) | API and application boundaries | 0 |
| [BR-002](business-rules.md#br-002) | Authorised reads and availability | 2 |
| [BR-003](business-rules.md#br-003) | Staff authority and account lifecycle | 33 |
| [BR-004](business-rules.md#br-004) | Health forms and coaching access | 6 |
| [BR-005](business-rules.md#br-005) | Admin permission groups | 8 |
| [BR-006](business-rules.md#br-006) | Trainer login email | 8 |
| [BR-007](business-rules.md#br-007) | Sign-in, daily verification and sign-out | 5 |
| [BR-008](business-rules.md#br-008) | Authenticator recovery | 2 |
| [BR-009](business-rules.md#br-009) | Save conflicts and lost replies | 101 |
| [BR-010](business-rules.md#br-010) | Session editor lifetime | 9 |
| [BR-011](business-rules.md#br-011) | Errors, connectivity and feedback | 23 |
| [BR-012](business-rules.md#br-012) | Purchased terms and validity | 9 |
| [BR-013](business-rules.md#br-013) | Purchase notices and matching | 4 |
| [BR-014](business-rules.md#br-014) | Open bookings and postponement | 2 |
| [BR-015](business-rules.md#br-015) | Trainer cover and session assignment | 6 |
| [BR-016](business-rules.md#br-016) | Deletion and retained evidence | 3 |
| [BR-017](business-rules.md#br-017) | Booking archives and media | 1 |
| [BR-018](business-rules.md#br-018) | Exercise plans and previous plans | 2 |
| [BR-019](business-rules.md#br-019) | Durability and truthful delivery | 1 |
| [BR-020](business-rules.md#br-020) | Private drafts and time away | 1 |
| [BR-021](business-rules.md#br-021) | Autofill and account navigation | 1 |
| [BR-022](business-rules.md#br-022) | Undo eligibility | 3 |
| [BR-023](business-rules.md#br-023) | Batch restoration | 1 |
| [BR-024](business-rules.md#br-024) | Undo recovery | 4 |
| [BR-025](business-rules.md#br-025) | Session review and signatures | 4 |
| [BR-026](business-rules.md#br-026) | Completion and credit accounting | 2 |
| [BR-027](business-rules.md#br-027) | Report action receipts | 2 |
| [BR-028](business-rules.md#br-028) | Report history | 1 |
| [BR-029](business-rules.md#br-029) | Legacy session opening | 1 |
| [BR-030](business-rules.md#br-030) | Email corrections | 4 |
| [BR-031](business-rules.md#br-031) | Authentication and route checks | 1 |
| [BR-032](business-rules.md#br-032) | Outcomes and session summaries | 3 |
| [BR-033](business-rules.md#br-033) | Progress eligibility | 4 |
| [BR-034](business-rules.md#br-034) | Client-facing summary | 1 |
| [BR-035](business-rules.md#br-035) | Product scope | 0 |
| [BR-036](business-rules.md#br-036) | Product boundaries | 2 |
| [BR-037](business-rules.md#br-037) | Personal fields and Trainer self-edit | 8 |
| [BR-038](business-rules.md#br-038) | Onboarding and purchases | 19 |
| [BR-039](business-rules.md#br-039) | Client, staff and package lifecycle | 31 |
| [BR-040](business-rules.md#br-040) | Eligible booking deletion | 4 |
| [BR-041](business-rules.md#br-041) | Package reassignment and weekly schedules | 5 |
| [BR-042](business-rules.md#br-042) | Session time and schedule permissions | 4 |
| [BR-043](business-rules.md#br-043) | Attendance, credit and pay effects | 2 |
| [BR-044](business-rules.md#br-044) | Pay periods, rates and approvals | 12 |
| [BR-045](business-rules.md#br-045) | Messages and renewal reminders | 18 |
| [BR-046](business-rules.md#br-046) | PDF-only progress sharing, report scope and provenance | 3 |
| [BR-047](business-rules.md#br-047) | Sharing PDFs and selected recordings | 15 |
| [BR-048](business-rules.md#br-048) | Exercise library and media | 3 |
| [BR-049](business-rules.md#br-049) | Recording, compatibility and expiry | 6 |
| [BR-050](business-rules.md#br-050) | Playback and private media | 6 |
| [BR-051](business-rules.md#br-051) | Navigation, lists, popups and calendar | 56 |
| [BR-052](business-rules.md#br-052) | Shared controls and layout | 18 |
| [BR-053](business-rules.md#br-053) | Trainer attribution | 3 |
| [BR-054](business-rules.md#br-054) | Data model and service contracts | 0 |
| [BR-055](business-rules.md#br-055) | Assessment revisions and PDF exchange | 27 |
| [BR-056](business-rules.md#br-056) | Answer validation and limits | 5 |
| [BR-057](business-rules.md#br-057) | Singapore time, units and package policy | 10 |
| [BR-058](business-rules.md#br-058) | Capacity, cost and backup planning | 0 |
| [BR-059](business-rules.md#br-059) | Release image controls | 0 |
| [BR-060](business-rules.md#br-060) | Deployment and recovery boundaries | 0 |
| [BR-061](business-rules.md#br-061) | Migration compatibility | 0 |
| [BR-062](business-rules.md#br-062) | Milestones and acceptance | 0 |
| [BR-063](business-rules.md#br-063) | Service and workflow parity | 0 |
| [BR-064](business-rules.md#br-064) | Release and live acceptance | 0 |
| [BR-065](business-rules.md#br-065) | Staff and client email | 4 |
| [BR-066](business-rules.md#br-066) | Read caching and freshness | 26 |
| [BR-067](business-rules.md#br-067) | Unsaved Changes, Save and Leave | 6 |

## Observation index

Each source has one primary category. The rule links identify how to judge the scenario. For a difference in status or wording, use the matching Oracle state and the latest approved copy. **C12 and C17 have no recoverable scenario.** They cannot support a change or a product question.

| Category | Through #260 | Later | Total |
| --- | ---: | ---: | ---: |
| [Return and reconnect](#return-and-reconnect) | 6 | 21 | 27 |
| [Access and identity](#access-and-identity) | 6 | 27 | 33 |
| [Changed records](#changed-records) | 10 | 23 | 33 |
| [Confirmation and cancellation](#confirmation-and-cancellation) | 7 | 14 | 21 |
| [Interrupted actions](#interrupted-actions) | 23 | 10 | 33 |
| [Results and navigation](#results-and-navigation) | 9 | 15 | 24 |
| [Unsaved work](#unsaved-work) | 2 | 4 | 6 |
| [Input validation](#input-validation) | 12 | 5 | 17 |
| [Loading and presentation](#loading-and-presentation) | 10 | 8 | 18 |
| [Search and displayed values](#search-and-displayed-values) | 8 | 10 | 18 |
| [Changes to linked information](#changes-to-linked-information) | 13 | 9 | 22 |
| [Files and sharing](#files-and-sharing) | 11 | 14 | 25 |
| [Insufficient source detail](#insufficient-source-detail) | 0 | 2 | 2 |
| **Total** | **117** | **162** | **279** |

### Return and reconnect

[Category scope and exceptions](business-rules.md#return-and-reconnect)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.143 | A credential expired during a valid sign-in check. Add Trainer could bypass the discard warning. | [BR-007](business-rules.md#br-007), [BR-011](business-rules.md#br-011), [BR-031](business-rules.md#br-031), [BR-051](business-rules.md#br-051) | Preserve the signed-in editor and its discard warning on a recoverable token expiry. | Prior main |
| 257.145 | An update request could discard unresolved work or need another tap. | [BR-009](business-rules.md#br-009), [BR-051](business-rules.md#br-051) | Defer one requested update until outstanding work is safe. | Prior main |
| 257.146 | Sign-out during daily verification hid the loss of unsaved edits. | [BR-007](business-rules.md#br-007), [BR-067](business-rules.md#br-067) | Include the warning in the single sign-out decision even while locked. | Prior main |
| 259.30 | A quiet wake left bookings stale. | [BR-011](business-rules.md#br-011), [BR-066](business-rules.md#br-066) | Refresh affected bookings after a silent wake. | Prior main |
| 260.23 | Client editors could submit while access was being checked. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Pause the action until relevant access checks complete. | Prior main |
| 260.30 | A replacement selection lacked protection through daily verification. | [BR-007](business-rules.md#br-007), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Protect the replacement selection through daily verification. | Prior main |
| S07 | A wake with only a missed socket event was suspected. | [BR-011](business-rules.md#br-011), [BR-066](business-rules.md#br-066) | Check the next return or navigation after a missed event. No additional poll follows from this report. | Unverified |
| Staff13 | A queued update can disappear during the same user’s daily verification. | [BR-007](business-rules.md#br-007), [BR-051](business-rules.md#br-051) | Retain the same account's queued update through daily verification. | Mismatch |
| Staff14 | A daily verification hold returned 423. | [BR-007](business-rules.md#br-007) | The daily verification hold is expected. Require a successful unlock to restore private work. | No breach shown |
| R01b | An effective purchase can discard an open editor without changing the viewer’s rights. | [BR-003](business-rules.md#br-003), [BR-015](business-rules.md#br-015) | Preserve work if the effective assignment still authorises it. | Source only |
| R02a | A profile refresh can discard an authorised worksheet during unrelated changes. | [BR-004](business-rules.md#br-004), [BR-055](business-rules.md#br-055) | Preserve an authorised worksheet on unrelated profile updates. | Mismatch |
| R02c | Signing controls can stay missing after two failed post-save reads, even after a successful read. | [BR-010](business-rules.md#br-010), [BR-025](business-rules.md#br-025) | Restore permitted signing actions when the required reads recover. | Mismatch |
| R04a | An unrelated pending or failed coaching notes read can erase the open worksheet. | [BR-004](business-rules.md#br-004), [BR-055](business-rules.md#br-055) | Keep form work independent of unrelated coaching note reads. | Mismatch |
| R04b | Temporary checks can retire an email waiver, client creation or Add Package prompt. | [BR-009](business-rules.md#br-009), [BR-051](business-rules.md#br-051) | Hold the unsubmitted decision during temporary access checks. | Source only |
| R04d | Inbox decisions and Dashboard renewals can resume before their current subject is checked. | [BR-045](business-rules.md#br-045), [BR-066](business-rules.md#br-066) | Recheck the current decision subject before enabling Confirm. | Mismatch |
| R04e | A returning booking can allow confirmation before its assignment check finishes. | [BR-010](business-rules.md#br-010), [BR-015](business-rules.md#br-015) | Verify current booking assignment on return. | Mismatch |
| R04f | Single and batch pay approvals can resume while detail or list data is still being checked. | [BR-044](business-rules.md#br-044), [BR-066](business-rules.md#br-066) | Require all relevant pay reads to settle before approving. | Mismatch |
| R04h | Trainer General, Rates, Permissions, Availability or Reactivate can lose an unsubmitted decision on a temporary check. | [BR-009](business-rules.md#br-009), [BR-051](business-rules.md#br-051) | Preserve pending Trainer details, rates, permissions and availability decisions while checking. | Mismatch |
| R04i | An authenticator reset can confuse a temporary check with a changed profile. | [BR-008](business-rules.md#br-008) | Keep the reset paused during transient checks and recheck identity before submission. | Fixture |
| R04o | An Exercise, Content or template confirmation can stay enabled while a selected catalogue detail reloads. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Pause affected catalogue decisions until their own reads settle. | Mismatch |
| R04n | Focus, visibility and page restoration can enable Confirm during the return check. | [BR-051](business-rules.md#br-051), [BR-066](business-rules.md#br-066) | Overlapping return events cannot release Confirm prematurely. | Mixed |
| R05e | A previous permission save can let the next Trainer confirmation skip a slower current read. | [BR-005](business-rules.md#br-005), [BR-066](business-rules.md#br-066) | A previous save cannot satisfy a later review's access check. | Mismatch |
| R05f | Returning to a selected Admin can leave the old details confirmable. | [BR-003](business-rules.md#br-003), [BR-066](business-rules.md#br-066) | Verify the selected Admin's current details on return. | Fixture |
| R09a | A failed template or list read can leave the purchase review paused after reconnect. | [BR-038](business-rules.md#br-038), [BR-066](business-rules.md#br-066) | Recover each required template and list read independently. | Source only |
| R09b | Approve All can remain paused after only one of two pay reads recovers. | [BR-044](business-rules.md#br-044), [BR-066](business-rules.md#br-066) | Resume Approve All only after all required data recovers. | Mismatch |
| R09c | An earlier retry can mask later checked Owner details or personal email status. | [BR-006](business-rules.md#br-006), [BR-066](business-rules.md#br-066) | Do not let an old retry supersede current Owner or email checks. | Mismatch |
| R10a | Final review can stay blocked after an interrupted Trainer match. | [BR-013](business-rules.md#br-013), [BR-038](business-rules.md#br-038) | Retry the match read on reconnect without submitting the purchase. | Source only |

### Access and identity

[Category scope and exceptions](business-rules.md#access-and-identity)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.149 | Combining grants could hide permitted actions or enable a forbidden one. | [BR-003](business-rules.md#br-003), [BR-004](business-rules.md#br-004), [BR-005](business-rules.md#br-005), [BR-038](business-rules.md#br-038) | Combine only independently granted rights for each action and target. | Prior main |
| 257.150 | Cover for one booking could mask separate rights on another purchase. | [BR-015](business-rules.md#br-015), [BR-053](business-rules.md#br-053) | Preserve independent purchase rights during cover. | Prior main |
| 257.152 | A covering Trainer could see a blank name on another purchase. | [BR-015](business-rules.md#br-015), [BR-039](business-rules.md#br-039), [BR-053](business-rules.md#br-053) | Use the package's own Trainer in each permitted row. | Prior main |
| 258.K | Old Account links could open the wrong role profile. | [BR-003](business-rules.md#br-003), [BR-021](business-rules.md#br-021), [BR-051](business-rules.md#br-051) | Reopen only the account's own authorised profile. | Prior main |
| 260.22 | A prepared report remained available after access was withdrawn. | [BR-003](business-rules.md#br-003), [BR-028](business-rules.md#br-028), [BR-046](business-rules.md#br-046) | Recheck access before opening or handing off prepared reports. | Prior main |
| 260.27 | A withdrawn action left an unsubmitted prompt active. | [BR-003](business-rules.md#br-003), [BR-009](business-rules.md#br-009), [BR-051](business-rules.md#br-051) | Retire a withdrawn target. A change in editing rights alone follows the access rule. | Prior main |
| 261.11 | Another user’s package deactivation replaced the editor’s access scope. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039) | Recheck remaining access before retiring affected editors. | Prior main |
| C08 | Removing access to a selected client tab can leave a blank panel. | [BR-003](business-rules.md#br-003), [BR-051](business-rules.md#br-051) | When a tab becomes forbidden use the permitted profile overview. | Source only |
| C09/C14 | Cover can mask rights from a separate purchase, including the current weekly schedule. | [BR-015](business-rules.md#br-015), [BR-041](business-rules.md#br-041) | Evaluate each separate purchase and schedule during cover. | Source only |
| Staff01 | Losing permission to edit Trainers can leave a General or email editor active. | [BR-003](business-rules.md#br-003), [BR-006](business-rules.md#br-006) | Hide newly forbidden actions. Preserve authorised input and let the API decide an existing submission. | Mismatch |
| Staff09 | The outcome of a revoked receipt after access loss was unclear. | [BR-003](business-rules.md#br-003), [BR-009](business-rules.md#br-009) | Do not reveal a revoked result or infer failure from denied access. | Unverified |
| Staff16 | An active Trainer cannot edit the five approved personal fields. | [BR-037](business-rules.md#br-037) | Allow own phone, birthday, gender, type and qualifications while hiding public visibility. | Mismatch |
| R05g | A newly inactive Admin can lose its email editor while an invisible edit guard blocks Reactivate. | [BR-003](business-rules.md#br-003), [BR-006](business-rules.md#br-006), [BR-051](business-rules.md#br-051) | Retire invalid email work and its navigation guard together. | Fixture |
| R12a | A replaced Trainer scope can look like a failed read after rejecting details, rates, permissions or availability. | [BR-003](business-rules.md#br-003), [BR-009](business-rules.md#br-009) | Distinguish a replaced authorised profile from a failed refresh. | Mismatch |
| R12c | A replaced client scope can be described as an unavailable read after a rejected inline or Health edit. | [BR-003](business-rules.md#br-003), [BR-009](business-rules.md#br-009) | Report the actual authorised client scope after a refused change. | Mismatch |
| R17d | Grant loss can leave a stale package template or exercise draft and a navigation warning. | [BR-003](business-rules.md#br-003), [BR-051](business-rules.md#br-051) | Hide newly forbidden controls. Preserve authorised input and release abandoned guards on exit. | Mismatch |
| R18a | Revoking Trainer status permission before Confirm can strand a replacement selection and its guard. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039) | Keep the authorised selection usable or dismissible. A changed grant cannot leave a hidden guard. | Mismatch |
| R18b | Revoking Trainer status permission after Confirm can remove the popup, spinner and follow-up read. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep submitted Trainer deactivation locked while viewing remains authorised. | Mismatch |
| R18c | Revoking Health access before Confirm can leave a blank unsaved worksheet and a stale guard. | [BR-003](business-rules.md#br-003), [BR-004](business-rules.md#br-004) | Distinguish removal of Manage Health Forms from loss of viewing access. Retire only forbidden views. | Mismatch |
| R18d1 | Revoking Client status permission after Confirm can drop a Deactivate Client submission from view. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the submitted client deactivation visible through settlement if still readable. | Separate trial |
| R18d2 | Revoking Client status permission after Confirm can detach Reactivate Client from its follow-up read. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the submitted client reactivation and its follow-up read together. | Separate trial |
| R18d3 | Revoking package management after Confirm can drop a purchased-package deactivation popup. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the submitted purchase deactivation visible if still readable. | Separate trial |
| R18d4 | Revoking package management after Confirm can drop a purchased-package reactivation popup. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the submitted purchase reactivation visible if still readable. | Separate trial |
| R18d5 | Revoking permission after Confirm can hide the active Delete Upcoming Sessions request. | [BR-003](business-rules.md#br-003), [BR-040](business-rules.md#br-040), [BR-051](business-rules.md#br-051) | Keep the submitted deletion and guard until settlement. | Separate trial |
| R18d6 | Revoking Trainer assignment permission after Confirm can close the pending reassignment dialog. | [BR-003](business-rules.md#br-003), [BR-041](business-rules.md#br-041), [BR-051](business-rules.md#br-051) | Preserve the reassignment decision until the API resolves it. | Separate trial |
| R18d7 | Losing Health Forms access during Complete can discard the worksheet while the command runs. | [BR-003](business-rules.md#br-003), [BR-004](business-rules.md#br-004), [BR-055](business-rules.md#br-055) | Preserve submitted Complete and its answers while still authorised to view. | Separate trial |
| R18d8 | Removing only the Add action can remount an unrelated submitted purchase row. | [BR-003](business-rules.md#br-003), [BR-038](business-rules.md#br-038) | Removing Add must not remount an unrelated submitted purchase. | Unverified |
| R18d9 | A direct Health draft save or import can lose its original form during a grant change. | [BR-003](business-rules.md#br-003), [BR-055](business-rules.md#br-055) | Keep direct draft and import results with their original form while visible. | Unverified |
| R18e | Removing Add Package permission during a submitted renewal can lose the saved-row reveal. | [BR-003](business-rules.md#br-003), [BR-038](business-rules.md#br-038) | Reveal a successful renewal where the purchase is still readable. | Unverified |
| R18f | Client reactivation can keep the spinner but drop its navigation guard after grant loss. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the reactivation navigation lock with its pending spinner. | Separate trial |
| R19e | An Admin who loses Content edit permission during Save can lose the pending decision and spinner. | [BR-003](business-rules.md#br-003), [BR-051](business-rules.md#br-051) | Keep the submitted Content confirmation and spinner while visibility remains. | Separate trial |
| R19f | Permission loss can discard visible submitted edits and their guard while the spinner remains. | [BR-003](business-rules.md#br-003), [BR-051](business-rules.md#br-051) | Keep submitted details and their navigation guard together. | Separate trial |
| R19g | Withdrawing Trainer lifecycle permission during Reactivate can close the active command’s dialog. | [BR-003](business-rules.md#br-003), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the submitted Trainer reactivation visible while authorised. | Separate trial |

### Changed records

[Category scope and exceptions](business-rules.md#changed-records)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 258.C | Immediate Edit could use values from a late read. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Bind Edit to the values reviewed even when a read finishes late. | Prior main |
| 259.10 | A partner edit overwrote shared notes or hid a cleared field. | [BR-037](business-rules.md#br-037), [BR-055](business-rules.md#br-055) | Keep personal and shared fields separate and show cleared values. | Prior main |
| 259.28 | A generated summary overwrote changes to its source plan. | [BR-009](business-rules.md#br-009), [BR-032](business-rules.md#br-032) | Bind the generated summary to its reviewed source plan. | Prior main |
| 259.40 | A stale edit retried the rejected version without a new review. | [BR-009](business-rules.md#br-009) | Require a fresh review after rejection. | Prior main |
| 259.41 | Delayed email status showed an older request. | [BR-006](business-rules.md#br-006), [BR-030](business-rules.md#br-030) | Ignore outdated email status responses. | Prior main |
| 259.42 | A completed or replaced email reservation stayed open. | [BR-006](business-rules.md#br-006), [BR-030](business-rules.md#br-030) | Retire the completed or replaced email request. | Prior main |
| 260.31 | A rejected template edit reused stale catalogue terms. | [BR-009](business-rules.md#br-009), [BR-012](business-rules.md#br-012) | Require fresh catalogue terms after rejection. | Prior main |
| 260.32 | A rejected availability edit could keep using the old version. | [BR-009](business-rules.md#br-009), [BR-042](business-rules.md#br-042) | Require a fresh availability comparison after rejection. | Prior main |
| 260.33 | An unresolved template change picked up newer terms on retry. | [BR-009](business-rules.md#br-009), [BR-012](business-rules.md#br-012) | Retain original template terms on recovery. | Prior main |
| 260.37 | Trainer reactivation could silently use a newer version. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039) | Never silently replace the reviewed Trainer version. | Prior main |
| 261.5 | A definite rejection left an obsolete review or an unclear result. | [BR-009](business-rules.md#br-009), [BR-011](business-rules.md#br-011) | Close obsolete popups and explain the failed save once. | Prior main |
| 261.9 | A rejected Health edit reused cached answers. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Read the current authorised worksheet after a conflict. | Prior main |
| C01/C06/C10 | A rejected client review could keep stale terms or discard an inline proposal. | [BR-009](business-rules.md#br-009) | Refresh after rejection and preserve eligible inline input for comparison. | Unverified |
| C03 | Rejected Health and import reviews needed a fresh record. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | See 261.9 for the same rejected worksheet and import review. | See 261.9 |
| S02/S12 | After a booking changes, an obsolete schedule or recording decision can remain active. | [BR-009](business-rules.md#br-009), [BR-010](business-rules.md#br-010) | Invalidate obsolete booking or recording reviews without changing a submitted command. | Mismatch |
| Staff05 | A rejected staff email edit can lose the proposal or permit an old-version send. | [BR-009](business-rules.md#br-009), [BR-030](business-rules.md#br-030) | Keep authorised input and require a new email review after refusal. | Mismatch |
| Staff10 | An attachment with identical filename and size can disappear from the conflict comparison. | [BR-009](business-rules.md#br-009), [BR-067](business-rules.md#br-067) | Compare actual attachment changes even for matching names and sizes. | Mismatch |
| R01c | Cancelling a pending email elsewhere can make a subsequent correction repeat the old reservation. | [BR-006](business-rules.md#br-006), [BR-030](business-rules.md#br-030) | A cancelled request cannot be used to repeat a correction. | Source only |
| R02b | A competing first worksheet can leave a stale Complete or Save as Draft review active. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Reject a competing first worksheet and obtain its current revision. | Mismatch |
| R04j | The Trainer replacement decision can stay active after the Trainer record changes. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039) | Require current Trainer and replacement data. | Mismatch |
| R04k | A pending staff email decision can survive a profile version change. | [BR-006](business-rules.md#br-006), [BR-009](business-rules.md#br-009) | Require review of the current profile before changing email. | Mismatch |
| R04l | An old invitation can remain confirmable after resetting Add Admin or Add Trainer. | [BR-051](business-rules.md#br-051), [BR-065](business-rules.md#br-065) | An obsolete invitation review cannot submit after its form was discarded. | Mismatch |
| R05a | A checked client, purchase or person version can change while a confirmation is open. | [BR-009](business-rules.md#br-009) | Preserve the reviewed version. Never silently rebase a save on a newer record. | Mismatch |
| R05b | A retained General, Remarks or Health Note proposal may omit the current saved values on a second review. | [BR-009](business-rules.md#br-009) | Compare retained proposals with current saved fields on renewed review. | Mismatch |
| R05c | An obsolete time, plan, previous plan, outcome, summary or Postpone decision can stay open. | [BR-009](business-rules.md#br-009), [BR-010](business-rules.md#br-010) | Bind each session review to the version the user saw. | Mismatch |
| R05d | Cancelling a conflicting session edit can redisplay the obsolete booking. | [BR-010](business-rules.md#br-010) | Cancel must restore the latest authorised booking. | Unverified |
| R05h | A staff profile can omit the changed values from a renewed comparison. | [BR-009](business-rules.md#br-009) | Include the latest authorised values when reviewing staff changes again. | Mismatch |
| R06a | Opening Previous Plan and cancelling can replace the original plan revision, risking an overwrite. | [BR-009](business-rules.md#br-009), [BR-036](business-rules.md#br-036) | Cancelling Previous Plan preserves the original plan revision. | Unverified |
| R06b | A changed record can withdraw the original decision without an explanation. | [BR-009](business-rules.md#br-009), [BR-011](business-rules.md#br-011) | Explain a rejected submission once. A deliberate Cancel needs no rejection banner. | Mismatch |
| R07b | An Admin edit can use the earlier conflict read even after a newer checked version arrives. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Use the newest checked Admin data for a new review. | Fixture |
| R07c | A later Content edit can compare against the earlier rejection snapshot. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Rebuild a Content comparison from the latest confirmed read. | Mismatch |
| R07d | Package template and exercise status reviews can attribute another person’s edits to this status change. | [BR-009](business-rules.md#br-009), [BR-048](business-rules.md#br-048) | Bind status changes to the reviewed target and report only their effects. | Mismatch |
| R08b | A Save Video or Remove Video decision can remain active after the exercise or clip changes. | [BR-009](business-rules.md#br-009), [BR-050](business-rules.md#br-050) | Check the reviewed exercise and asset version before a recording decision. | Mismatch |

### Confirmation and cancellation

[Category scope and exceptions](business-rules.md#confirmation-and-cancellation)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.157 | Reactivation kept the old all-clear during another date check. | [BR-039](business-rules.md#br-039), [BR-052](business-rules.md#br-052) | Suppress stale clearance while checking a replacement date. | Prior main |
| 257.160 | Trainer matching showed false empty results or blocked Back. | [BR-002](business-rules.md#br-002), [BR-013](business-rules.md#br-013), [BR-038](business-rules.md#br-038), [BR-051](business-rules.md#br-051) | Distinguish checking, failure and no matches while keeping Back usable. | Prior main |
| 259.46 | Approve All exposed the background while reading amounts. | [BR-044](business-rules.md#br-044), [BR-051](business-rules.md#br-051) | Hold the approval review and keep the background still. | Prior main |
| 257.127 | A lost reply replaced the original action with new recovery controls. | [BR-009](business-rules.md#br-009) | Retain the original action for bounded receipt checks. | Prior main |
| 260.39a | A delayed weekly preview could replace a later one. | [BR-009](business-rules.md#br-009), [BR-041](business-rules.md#br-041) | Ignore late previews for a previous schedule. | Prior main |
| 260.41a | An editor changed its background caption during confirmation. | [BR-051](business-rules.md#br-051) | Keep the underlying action label still during confirmation. | Prior main |
| 260.41c | Health Complete needed a confirmation across all eleven forms. | [BR-051](business-rules.md#br-051), [BR-055](business-rules.md#br-055) | Confirm Complete for all 11 forms. | Prior main |
| 261.1 | An Availability preview lacked the profile sizing context. | [BR-052](business-rules.md#br-052) | Verify Availability in its real profile and shared button layout. | Prior main |
| 261.2 | Reassignment changed its background label during submission. | [BR-051](business-rules.md#br-051) | Keep the reassignment background unchanged during submission. | Prior main |
| 261.3 | Reactivation removed part of the submitted review. | [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Keep the entire reactivation decision visible until settlement. | Prior main |
| 261.4 | Client deactivation showed a second spinner. | [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Show one spinner in Confirm during client deactivation. | Prior main |
| 261.6 | Postpone buttons were narrower than other confirmation pairs. | [BR-052](business-rules.md#br-052) | Use equal full-footer confirmation actions for Postpone. | Prior main |
| 261.12 | A loading review blocked cancellation or moved progress into the background. | [BR-051](business-rules.md#br-051) | Keep Cancel available during checks and keep progress in the foreground. | Prior main |
| Staff11 | Trainer deactivation needed an idle background and closure after rejection. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Freeze the background and close rejected Trainer decisions. | Prior main |
| R04c | Discard Changes and Leave Form can stay enabled while the Health record is being checked. | [BR-051](business-rules.md#br-051), [BR-055](business-rules.md#br-055) | Pause the affirmative discard action while checking. The user can still cancel the decision. | Source only |
| R04m | Withdrawing rate access during a Trainer invitation can move progress behind the popup. | [BR-005](business-rules.md#br-005), [BR-051](business-rules.md#br-051) | Keep the submitted invitation in place and let the API decide current rate access. | Mismatch |
| R10b | Cancel and Close were disabled while checking a replacement for Trainer deactivation. | [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Allow cancellation while checking replacements and ignore late results. | Deactivation |
| R10c | A read-only check can keep spinning behind a Leave decision. | [BR-011](business-rules.md#br-011), [BR-051](business-rules.md#br-051) | Check for competing progress behind the foreground decision. A pending read alone is allowed. | Mismatch |
| R10d | Client and purchased-package reactivation previews block Cancel during a replacement-date read. | [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Allow cancelling the date preview until actual submission. | Mismatch |
| R14b | The first tap immediately after a control mounts can lose the review. | [BR-051](business-rules.md#br-051) | Accept the first deliberate tap once available and ignore obsolete setup callbacks. | Mismatch |
| R19a | A changed report during ZIP packing was seen with two progress indicators. | [BR-011](business-rules.md#br-011), [BR-047](business-rules.md#br-047) | Show only the active preparation indicator and suppress obsolete output. | Unverified |

### Interrupted actions

[Category scope and exceptions](business-rules.md#interrupted-actions)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.147 | One person’s pending form or a changed grant could block another. | [BR-004](business-rules.md#br-004), [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Separate pending forms by person and apply each current grant. | Prior main |
| 257.158 | A missing purchase receipt trapped the original choice. | [BR-009](business-rules.md#br-009), [BR-038](business-rules.md#br-038) | Retain the first purchase intent until the receipt resolves. | Prior main |
| 258.B | Partners could share one unresolved assessment command. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Give each partner a separate pending command. | Prior main |
| 258.E | An unresolved Undo blocked another eligible Undo. | [BR-009](business-rules.md#br-009), [BR-022](business-rules.md#br-022), [BR-024](business-rules.md#br-024) | Isolate Undo by deletion batch. | Prior main |
| 258.J | A grant change could replace the original unresolved invitation. | [BR-009](business-rules.md#br-009), [BR-065](business-rules.md#br-065) | Preserve invitation identity and recheck current permission. | Prior main |
| 259.11 | A failed check before dispatch lost worksheet answers. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Retain answers after a failed preflight and leave the form usable. | Prior main |
| 259.13 | A receipt arriving after another Edit could claim a request was closed. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Attach receipts to the original edit only. | Prior main |
| 259.14 | An unavailable receipt blocked the other partner. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Preserve work for the unaffected partner during a receipt outage. | Prior main |
| 259.15 | A second PDF inherited an interrupted import. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Bind the import to the exact file and person. | Prior main |
| 259.16 | A receipt outage blocked unrelated portal reads. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Limit a missing receipt to its command. | Prior main |
| 259.17 | An unresolved package or status action blocked other records. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039) | Keep actions on unrelated purchases and clients independent. | Prior main |
| 259.20 | Disabling the read cache hid pending drafts. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Keep pending edits independent of the optional read cache. | Prior main |
| 259.27 | An interrupted session save blocked the next booking. | [BR-009](business-rules.md#br-009), [BR-010](business-rules.md#br-010) | Scope interrupted saves to the specific booking. | Prior main |
| 259.39 | Interrupted staff or pay actions blocked unrelated work. | [BR-009](business-rules.md#br-009), [BR-044](business-rules.md#br-044) | Isolate staff and pay actions by target. | Prior main |
| 259.44 | Invitation throttling permanently froze the Admin form. | [BR-009](business-rules.md#br-009), [BR-065](business-rules.md#br-065) | Allow a deliberate retry after a confirmed pre-send failure. | Prior main |
| 260.20 | Contact and note saves shared recovery or blocked a second client. | [BR-009](business-rules.md#br-009), [BR-020](business-rules.md#br-020) | Separate notes and contacts by person and command. | Prior main |
| 260.24 | One inbox decision blocked another request, cancellation or renewal. | [BR-009](business-rules.md#br-009), [BR-045](business-rules.md#br-045) | Limit pending decisions to their own requests. | Prior main |
| 260.25 | A timed-out session review could start a write after a late body read. | [BR-009](business-rules.md#br-009), [BR-010](business-rules.md#br-010) | Ignore late review results after timeout. | Prior main |
| 260.26 | A failed report check blocked an unrelated selection. | [BR-009](business-rules.md#br-009), [BR-047](business-rules.md#br-047) | Bind report checks to the current selection only. | Prior main |
| 260.28 | An interrupted staff or catalogue edit blocked another target. | [BR-009](business-rules.md#br-009) | Separate receipt recovery across staff and catalogue records. | Prior main |
| 260.29 | A delayed Trainer deactivation receipt could lead to another write. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039) | Resolve deactivation before another attempt on that command. | Prior main |
| 260.36 | Failure before dispatch was treated as an uncertain write. | [BR-009](business-rules.md#br-009) | Distinguish pre-dispatch failure from uncertain delivery. | Prior main |
| 257.129 | Admin creation and recording recovery needed the original request and recording. | [BR-009](business-rules.md#br-009), [BR-049](business-rules.md#br-049), [BR-065](business-rules.md#br-065) | Recover original invitation and recording identity. | Prior main |
| C02 | Creating a client can stay frozen when access verification fails before dispatch. | [BR-009](business-rules.md#br-009), [BR-038](business-rules.md#br-038) | Restore the client form when a check fails before dispatch. | Source only |
| S03 | An interrupted recording removal can block more work after its target disappears. | [BR-009](business-rules.md#br-009), [BR-050](business-rules.md#br-050) | Scope uncertain removal to the old asset and resolve access separately. | Mismatch |
| S14 | A later slot could start another Postpone preview before the original receipt was resolved. | [BR-009](business-rules.md#br-009), [BR-042](business-rules.md#br-042) | Resolve the original Postpone before attempting a replacement. | Fixture |
| Staff02 | An unavailable Content receipt can block the list or another entry. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | Keep unrelated Content records and the list usable. | Mismatch |
| Staff04 | An email verification or resend preflight failure looks like an uncertain provider call. | [BR-006](business-rules.md#br-006), [BR-009](business-rules.md#br-009) | Distinguish failure before sending from unknown delivery. | Mismatch |
| Staff15 | A storage operation had no additional timeout. | [BR-009](business-rules.md#br-009) | The receipt check limit cannot establish a new storage timeout. | No breach shown |
| R11c | An Admin, template or exercise status can flip while the original receipt is unresolved, leaving no usable action. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039) | Use the original action to reconcile a lost status reply despite a changed label. | Mixed |
| R12b | Reopening an interrupted template or exercise status change can treat the command as an ordinary edit. | [BR-009](business-rules.md#br-009) | Preserve status-change identity when reopening a pending operation. | Mixed |
| R19d | Batch approval was reported to refresh the list even for an uncertain outcome. | [BR-009](business-rules.md#br-009), [BR-044](business-rules.md#br-044) | A list read alone is allowed. Only the matching receipt can resolve an uncertain approval. | No breach shown |
| R19n | The existing action may check an unresolved receipt with a different number of taps across catalogues. | [BR-009](business-rules.md#br-009) | The same primary action checks the receipt first. Tap count alone does not prove a repeated save. | Unverified |

### Results and navigation

[Category scope and exceptions](business-rules.md#results-and-navigation)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.156 | History and upcoming sessions shared page state. A Progress link could open the wrong page. | [BR-046](business-rules.md#br-046), [BR-051](business-rules.md#br-051) | Keep purchase, exercise and list page selections independent. | Prior main |
| 257.167 | A correction notice lost the affected session. | [BR-043](business-rules.md#br-043), [BR-045](business-rules.md#br-045) | Identify the corrected session in its authorised notice. | Prior main |
| 259.7 | A rejected Add Package attempt froze the form. | [BR-009](business-rules.md#br-009), [BR-038](business-rules.md#br-038) | Settle a rejected purchase and allow a fresh authorised review. | Prior main |
| 259.31 | Another device settled a message while read or Undo stayed blocked. | [BR-009](business-rules.md#br-009), [BR-024](business-rules.md#br-024), [BR-045](business-rules.md#br-045) | Reconcile only the affected decision and reader. | Prior main |
| 259.35 | A pending Mark Unread suppressed the next message’s read. | [BR-009](business-rules.md#br-009), [BR-045](business-rules.md#br-045) | Scope each read-state command to one message. | Prior main |
| 259.36 | The banner said dismissed when another user renewed. | [BR-009](business-rules.md#br-009), [BR-045](business-rules.md#br-045) | Describe the actual completed renewal outcome. | Prior main |
| 257.131 | Removing a stale package action erased the rejection banner. | [BR-009](business-rules.md#br-009), [BR-011](business-rules.md#br-011) | Preserve the refusal banner through the refresh. | Prior main |
| 257.133 | A deactivated purchase moved to history before the receipt arrived. | [BR-009](business-rules.md#br-009), [BR-039](business-rules.md#br-039) | Do not move a purchase on an unconfirmed result. | Prior main |
| 260.39c | A report warning stayed visible after confirmation. | [BR-011](business-rules.md#br-011), [BR-047](business-rules.md#br-047) | Clear superseded warnings when the selection is confirmed. | Prior main |
| 261.8 | The refreshed booking erased the Postpone rejection message. | [BR-009](business-rules.md#br-009), [BR-042](business-rules.md#br-042) | Preserve the Postpone refusal across the booking refresh. | Prior main |
| S01 | Rapid reopening can send two reads or delay another message. | [BR-009](business-rules.md#br-009), [BR-045](business-rules.md#br-045) | Keep one active read per message without delaying other messages. | Mismatch |
| S09 | A newer inbox receipt could leave an old detail or decision on screen. | [BR-009](business-rules.md#br-009), [BR-045](business-rules.md#br-045) | Use the current receipt and subject when refreshing a decision. | Mismatch |
| S10 | Rejected Previous Plan, recording and expiry notices could give multiple instructions. | [BR-010](business-rules.md#br-010), [BR-011](business-rules.md#br-011) | Give one accurate outcome for an obsolete plan or recording decision. | Mismatch |
| Staff03 | A recovered Content save can leave the form frozen. | [BR-009](business-rules.md#br-009) | Settle the matching editor once a successful receipt is known. | Mismatch |
| R08c | A rejected authenticator reset can explain the wrong result before the correct profile loads. | [BR-008](business-rules.md#br-008), [BR-011](business-rules.md#br-011) | Report the actual reset outcome once without implying an unverified cause. | Mismatch |
| R13c | An off-page exercise edit could announce creation. An inactive template edit could announce deactivation. | [BR-009](business-rules.md#br-009), [BR-048](business-rules.md#br-048) | Report the submitted action regardless of list membership. | Deactivation |
| R13d | A rejected Content edit can show a generic error and a second explanation after the read. | [BR-009](business-rules.md#br-009), [BR-011](business-rules.md#br-011) | Show one explanation for a rejected Content edit. | Mismatch |
| R13e | A saved Content summary can show the receipt value even after a newer checked result arrives. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | A receipt cannot overwrite newer confirmed Content details. | Mismatch |
| R14e | Saving a plan and removing a recording can give a fragmented explanation. | [BR-011](business-rules.md#br-011), [BR-018](business-rules.md#br-018) | Explain a plan change and its recording consequence together. | Mismatch |
| R17a | Returning to the directory erased the Client or Trainer deactivation result. | [BR-011](business-rules.md#br-011), [BR-039](business-rules.md#br-039) | Keep the deactivation banner on the destination list. | Deactivation |
| R17g | Returning to Clients after Reactivate can erase its success result. | [BR-011](business-rules.md#br-011), [BR-039](business-rules.md#br-039) | Preserve the reactivation result when returning to Clients. | Mismatch |
| R17f | Closing a removed renewal before its read receipt settles can let a reload interrupt it. | [BR-009](business-rules.md#br-009), [BR-045](business-rules.md#br-045) | Do not interrupt an unresolved read receipt with an update. Closing a message is a separate action. | Mismatch |
| R19b | Rejected or uncertain individual and batch pay approvals can insert the same banner twice in succession. | [BR-009](business-rules.md#br-009), [BR-011](business-rules.md#br-011), [BR-044](business-rules.md#br-044) | Show one outcome for individual and batch pay actions. | Separate trial |
| R19c | A cached individual pay rejection can leave the old confirmation busy until the detail read settles. | [BR-009](business-rules.md#br-009), [BR-044](business-rules.md#br-044) | Close a definitively rejected pay confirmation before refreshing detail. | Observed |

### Unsaved work

[Category scope and exceptions](business-rules.md#unsaved-work)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 260.15 | A manager’s edit disappeared when the Trainer’s own grants changed. | [BR-003](business-rules.md#br-003), [BR-005](business-rules.md#br-005), [BR-009](business-rules.md#br-009) | Check the manager's independent authority when Trainer grants change. | Prior main |
| 260.39d | A delayed Trainer refresh replaced an edit started at the same time. | [BR-009](business-rules.md#br-009), [BR-066](business-rules.md#br-066) | A completed read must not overwrite a newer edit. | Prior main |
| R19h | Add or Edit Package can warn about discarding a pristine or reverted form. | [BR-067](business-rules.md#br-067) | Do not warn when opening and leaving an untouched or restored package. | Unverified |
| R19i | Saving an unchanged package can submit after Confirm. | [BR-067](business-rules.md#br-067) | Disable ordinary Save when package fields match the original. | Unverified |
| R19l | A live refresh might make an untouched exercise appear edited. | [BR-067](business-rules.md#br-067) | Background refresh alone cannot make an exercise edit dirty. | Unverified |
| R19m | Admin, Trainer and Owner editor guards begin at different points. | [BR-067](business-rules.md#br-067) | Compare unchanged staff forms consistently before warning on exit. | Unverified |

### Input validation

[Category scope and exceptions](business-rules.md#input-validation)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 258.D | A time outside client availability lacked its own explanation. | [BR-013](business-rules.md#br-013), [BR-038](business-rules.md#br-038) | Explain a slot outside client availability separately. | Prior main |
| 258.V | Staff identity, contact and date validation differed from API checks. | [BR-037](business-rules.md#br-037), [BR-052](business-rules.md#br-052) | Check the same staff input constraints on both sides. | Prior main |
| 259.3 | A tab in a stored health answer could block Admin startup. | [BR-055](business-rules.md#br-055), [BR-056](business-rules.md#br-056), [BR-066](business-rules.md#br-066) | Read legacy tabs without changing new-answer validation. | Prior main |
| 259.4 | Early four-digit birthdays could stop startup. | [BR-037](business-rules.md#br-037), [BR-057](business-rules.md#br-057), [BR-066](business-rules.md#br-066) | Load valid historical birthdays without blocking sign-in. | Prior main |
| 259.5 | A previously valid tabbed title broke Content reads. | [BR-005](business-rules.md#br-005), [BR-052](business-rules.md#br-052), [BR-066](business-rules.md#br-066) | Read stored titles independently of new-input checks. | Prior main |
| 259.6 | Previous Plan rejected a legacy multiline detail. | [BR-018](business-rules.md#br-018), [BR-036](business-rules.md#br-036) | Preserve accepted historical details when previewing a prior plan. | Prior main |
| 259.9 | Normalising phone input first concealed invalid characters. | [BR-037](business-rules.md#br-037) | Validate the original phone characters before formatting. | Prior main |
| 259.21 | A blank emergency relationship became Spouse. | [BR-037](business-rules.md#br-037) | Preserve an empty relationship without inventing an answer. | Prior main |
| 259.25 | Package dates could overflow the last calendar year. | [BR-012](business-rules.md#br-012), [BR-057](business-rules.md#br-057) | Reject a validity period extending beyond supported dates. | Prior main |
| 259.26 | A 2,001st measurement blocked startup. | [BR-033](business-rules.md#br-033), [BR-066](business-rules.md#br-066) | Page measurement history independently of startup. | Prior main |
| 259.43 | An unsupported replacement blocked a valid exercise text edit. | [BR-048](business-rules.md#br-048) | Reject unsupported replacements without losing the existing attachment. | Prior main |
| 259.45 | New staff addresses could contain an empty domain label. | [BR-037](business-rules.md#br-037) | Reject invalid domain components before inviting. | Prior main |
| C13 | Weekly preview or save can overflow the final calendar week. | [BR-041](business-rules.md#br-041), [BR-057](business-rules.md#br-057) | Reject impossible weeks safely at the calendar boundary. | Source only |
| C15 | A partial date could trigger reactivation preview or an all-clear. | [BR-039](business-rules.md#br-039), [BR-052](business-rules.md#br-052) | Only check reactivation after a complete valid date. | Source only |
| R02d | Seven search inputs enforce limits differently for typing, pasted text and composition. | [BR-037](business-rules.md#br-037), [BR-052](business-rules.md#br-052) | Apply the field's existing search limit consistently to all input methods. | Mismatch |
| R19j | Blank Create is available for Package and Exercise but disabled for Content. | [BR-052](business-rules.md#br-052) | Compare validation and focus on a ready form. A different initial button state alone does not prove a breach. | No breach shown |
| R19k | Invalid package and exercise fields can receive different focus or retain error state after correction. | [BR-052](business-rules.md#br-052) | Check first invalid field and error clearance on correction, without changing field requirements. | Unverified |

### Loading and presentation

[Category scope and exceptions](business-rules.md#loading-and-presentation)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.144 | Portrait on an installed iPad could block the workspace. | [BR-052](business-rules.md#br-052) | Keep the installed iPad usable in portrait when landscape locking fails. Verify rotation on hardware. | Prior main |
| 257.153 | Calendar hid cover help or described the wrong acting Trainer. | [BR-015](business-rules.md#br-015), [BR-051](business-rules.md#br-051), [BR-053](business-rules.md#br-053) | Show the same cover explanation and correct acting Trainer across views. | Prior main |
| 257.162 | A Singapore midnight rollover showed an empty calendar before its week arrived. | [BR-051](business-rules.md#br-051), [BR-057](business-rules.md#br-057) | Refresh the correct week at midnight without a false empty result. | Prior main |
| 257.163 | Day styling and keyboard focus made the date picker difficult to use. | [BR-051](business-rules.md#br-051), [BR-052](business-rules.md#br-052) | Keep selectable dates clear and keyboard focus visible. | Prior main |
| 257.164 | A corrected date range kept old results or a warning. | [BR-051](business-rules.md#br-051), [BR-052](business-rules.md#br-052) | Validate both endpoints and clear outdated errors and results. | Prior main |
| 257.165 | Navigation and suggestions sent focus to the wrong control. | [BR-051](business-rules.md#br-051), [BR-052](business-rules.md#br-052) | Focus the current enabled control only. | Prior main |
| 257.166 | Forms, printed worksheets and profile layouts clipped or covered inputs. | [BR-052](business-rules.md#br-052), [BR-055](business-rules.md#br-055) | Check clipping at actual device and print dimensions. | Unverified |
| 257.170 | Read-only Content looked editable and unsupported video could keep loading. | [BR-005](business-rules.md#br-005), [BR-011](business-rules.md#br-011), [BR-052](business-rules.md#br-052) | Separate read-only Content from editing and end failed media loading. | Prior main |
| 259.22 | Long client suggestions clipped at narrow widths. | [BR-052](business-rules.md#br-052) | Keep long suggestions legible and selectable on narrow screens. | Unverified |
| 260.41b | An off-page package lookup dropped the disabled summary. | [BR-012](business-rules.md#br-012), [BR-038](business-rules.md#br-038) | Preserve the selected summary during an off-page lookup. | Prior main |
| 261.10 | A viewport collapse or wrapped label moved a permission help panel. | [BR-005](business-rules.md#br-005) | Keep the help arrow anchored during resize and scroll. | Prior main |
| Staff12 | A transient read-only placeholder was reported. | [BR-011](business-rules.md#br-011), [BR-052](business-rules.md#br-052) | A temporary placeholder alone is inconclusive. Check for false permissions or actions as in R16b. | Unverified |
| R15c | Inactive badges can look like pending badges. | [BR-039](business-rules.md#br-039), [BR-052](business-rules.md#br-052) | Use the appropriate existing style for Inactive and Pending. | Mismatch |
| R16b | Content and Exercise loading placeholders can imply unavailable write access or show the wrong edit label. | [BR-005](business-rules.md#br-005), [BR-011](business-rules.md#br-011) | Keep loading placeholders neutral until actual actions are known. | Mismatch |
| R17b | Loading an inactive Client or Trainer can briefly show Deactivate before Reactivate. | [BR-011](business-rules.md#br-011), [BR-039](business-rules.md#br-039) | Hide the opposite lifecycle action during status checks. | Fixture |
| R17c | A loading package template can reserve the wrong status control. | [BR-011](business-rules.md#br-011), [BR-012](business-rules.md#br-012) | A loading template must not imply the wrong lifecycle action. | Mismatch |
| R17e | Session Overview can show controls during loading despite already known restrictions. | [BR-003](business-rules.md#br-003), [BR-011](business-rules.md#br-011) | Respect already known restrictions throughout session loading. | Mismatch |
| R18g | A superseded PDF check can make Share look active while taps are ignored. | [BR-011](business-rules.md#br-011), [BR-047](business-rules.md#br-047) | Disable obsolete PDF handoff while the required check is pending. | Mismatch |

### Search and displayed values

[Category scope and exceptions](business-rules.md#search-and-displayed-values)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.151 | Assigned Clients repeated a client and rejected a valid frequency. | [BR-039](business-rules.md#br-039) | Show one row per assigned client and search all qualifying packages. | Prior main |
| 257.155 | A corrected no-show affected history and same-day results could sort ambiguously. | [BR-033](business-rules.md#br-033), [BR-043](business-rules.md#br-043), [BR-051](business-rules.md#br-051) | Use the corrected attendance and deterministic chronological order. | Prior main |
| 257.168 | Message search, active filters and the pin limit disagreed with the list. | [BR-045](business-rules.md#br-045), [BR-051](business-rules.md#br-051) | Match visible words, active filters and permitted pins. | Prior main |
| 257.169 | Pay evidence lacked start times or showed the wrong approval date. | [BR-044](business-rules.md#br-044), [BR-057](business-rules.md#br-057) | Show the session time and actual Singapore approval date. | Prior main |
| 258.A | Membership wording differed for individual and couple clients. | [BR-057](business-rules.md#br-057) | Use Yes or No for gym membership on both client types. | Prior main |
| 258.H | Search missed Postpone wording when there was no replacement date. | [BR-045](business-rules.md#br-045), [BR-051](business-rules.md#br-051) | Match displayed postponement text without requiring a date. | Prior main |
| 259.24 | Assigned Clients search missed a partner’s email. | [BR-039](business-rules.md#br-039), [BR-051](business-rules.md#br-051) | Match either eligible partner in Assigned Clients. | Prior main |
| 259.38 | Visible booking times did not match search. | [BR-051](business-rules.md#br-051), [BR-057](business-rules.md#br-057) | Match the displayed session date and time. | Prior main |
| 261.7 | Single-session deletion and history used plural wording. | [BR-040](business-rules.md#br-040), [BR-045](business-rules.md#br-045) | Use singular wording for one deleted session. | Prior main |
| C04 | Client or purchased-package restoration can leave session numbers out of chronological order. | [BR-014](business-rules.md#br-014), [BR-039](business-rules.md#br-039) | Restore chronological numbering for scheduled bookings and leave Open unnumbered. | Source only |
| S13 | Search missed the recipient’s transfer or combined time-change wording. | [BR-045](business-rules.md#br-045), [BR-051](business-rules.md#br-051) | Match the reader's own transfer and combined change wording. | Source only |
| R01d | Content and Messages cannot find a legacy tabbed title by its displayed words. | [BR-045](business-rules.md#br-045), [BR-051](business-rules.md#br-051) | Match stored tabbed titles as their displayed words. | Mismatch |
| R03b | A recipient’s visible message heading can be unsearchable or contradict the empty state. | [BR-045](business-rules.md#br-045), [BR-051](business-rules.md#br-051) | Match the recipient's visible heading and use the corresponding empty state. | Mismatch |
| R11a | Whitespace-only searches can show active filters or the wrong empty state. | [BR-051](business-rules.md#br-051) | Treat whitespace alone as clearing only search. | Mismatch |
| R14c | A typed rest such as two minutes or a range can print as a count of seconds. | [BR-032](business-rules.md#br-032), [BR-047](business-rules.md#br-047) | Retain the intended rest units and ranges in summaries. | Mismatch |
| R14f | Single-session, day, pay and exercise counts can use plural wording. | [BR-045](business-rules.md#br-045), [BR-057](business-rules.md#br-057) | Use singular or plural wording matching the actual quantity. | Mismatch |
| R15a | Progress describes one completed session in the plural. | [BR-033](business-rules.md#br-033) | Use singular wording for one completed visit. | Mismatch |
| R15b | Package and batch reassignment searches can miss the reader’s visible sentence. | [BR-045](business-rules.md#br-045), [BR-051](business-rules.md#br-051) | Match each recipient's visible assignment description. | Source only |

### Changes to linked information

[Category scope and exceptions](business-rules.md#changes-to-linked-information)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.154 | An old review could still sign a changed booking. | [BR-010](business-rules.md#br-010), [BR-025](business-rules.md#br-025), [BR-026](business-rules.md#br-026) | Require current booking and signer evidence before signing. | Prior main |
| 257.159 | Renewal could silently substitute the first template. | [BR-012](business-rules.md#br-012), [BR-038](business-rules.md#br-038) | Preserve the explicit template or request a choice. | Prior main |
| 257.161 | An open purchase date could expire before submission. | [BR-009](business-rules.md#br-009), [BR-038](business-rules.md#br-038), [BR-057](business-rules.md#br-057) | Recheck the Singapore day before submission and preserve sent terms. | Prior main |
| 258.G | Postpone could use the wrong active purchase. | [BR-014](business-rules.md#br-014), [BR-042](business-rules.md#br-042) | Preserve the target booking's purchase when postponing. | Prior main |
| 259.8 | A late catalogue response closed a contact-only confirmation. | [BR-009](business-rules.md#br-009), [BR-038](business-rules.md#br-038) | Ignore a catalogue response unrelated to contact creation. | Prior main |
| 259.32 | Undo fetched the entire inbox and hit the 2,000-message limit. | [BR-024](business-rules.md#br-024), [BR-045](business-rules.md#br-045) | Retrieve the relevant Undo subject without depending on inbox size. | Prior main |
| 259.33 | Weekly review promised to preserve manually moved bookings. | [BR-041](business-rules.md#br-041) | Explain all affected eligible bookings including manual moves. | Prior main |
| 259.47 | A later eligible Trainer made an existing approval disappear. | [BR-044](business-rules.md#br-044) | Preserve the exact confirmed batch as eligibility changes. | Prior main |
| 260.21 | A temporary check lost the purchased-package choice, or stale terms could be reused. | [BR-009](business-rules.md#br-009), [BR-012](business-rules.md#br-012), [BR-038](business-rules.md#br-038) | Preserve the selected purchase through a temporary check and reject changed terms. | Prior main |
| 260.34 | A reopened pay approval could bind to a different revision. | [BR-009](business-rules.md#br-009), [BR-044](business-rules.md#br-044) | Keep the original pay revision when reopening. | Prior main |
| 260.35 | An individual approval showed a changed amount under the old review. | [BR-009](business-rules.md#br-009), [BR-044](business-rules.md#br-044) | Require a new review if the approved amount would change. | Prior main |
| 260.16 | The uncached pay overview could keep an old total after a fresh detail check. | [BR-044](business-rules.md#br-044), [BR-066](business-rules.md#br-066) | Refresh affected pay totals even with caching disabled. | Prior main |
| 260.39b | An open Undo decision survived its deadline. | [BR-016](business-rules.md#br-016), [BR-022](business-rules.md#br-022), [BR-024](business-rules.md#br-024) | Close expired Undo and enforce the server deadline. | Prior main |
| 261.13 | Renewal needed to hide deletion without eligible bookings and default it off otherwise. | [BR-016](business-rules.md#br-016), [BR-023](business-rules.md#br-023), [BR-040](business-rules.md#br-040) | Offer deletion only for qualifying bookings and keep it unchecked by default. Apply the existing batch Undo rule. | Prior main |
| C05 | A rejected Add Package review needs the current client and offer. | [BR-009](business-rules.md#br-009), [BR-038](business-rules.md#br-038) | Require the current client and offer after a refused purchase. | Unverified |
| C16 | Offering deletion with zero eligible bookings could imply a false Undo. | [BR-016](business-rules.md#br-016), [BR-022](business-rules.md#br-022), [BR-040](business-rules.md#br-040) | Offer deletion and Undo only for eligible bookings. | Prior main |
| C18 | A correction can show the wrong recorded identity or carry yesterday’s Singapore date past midnight. | [BR-055](business-rules.md#br-055), [BR-057](business-rules.md#br-057) | Bind the correction to the right person, actor and Singapore date. | Mismatch |
| S08 | A participant name can change without a new booking version while signing. | [BR-025](business-rules.md#br-025), [BR-026](business-rules.md#br-026) | Bind signature evidence to actual participants even if booking ID and version match. | Mismatch |
| R03a | Returning from Availability can show previous Trainer matches for Add Client or Add Package. | [BR-002](business-rules.md#br-002), [BR-013](business-rules.md#br-013), [BR-038](business-rules.md#br-038) | Refresh matches for the selected slot after availability changes. | Mismatch |
| R04g | An open signature can retain obsolete ink or signer evidence after return. | [BR-025](business-rules.md#br-025) | Never reuse obsolete signer evidence after a return check. | Mismatch |
| R07a | Add Client and Add Package can proceed before the selected terms return. | [BR-012](business-rules.md#br-012), [BR-038](business-rules.md#br-038) | Wait for the selected offer's terms before allowing the decision. | Source only |
| R08a | Moving an offer off the current page can show older terms or start unnecessary matching. | [BR-012](business-rules.md#br-012), [BR-038](business-rules.md#br-038) | Look up the selected offer by identity even when paged away. | Unverified |

### Files and sharing

[Category scope and exceptions](business-rules.md#files-and-sharing)

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| 257.148 | A PDF retry could change its key or keep an inaccessible import pending. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | Recover the same export request and retire denied imports. | Prior main |
| 257.171 | The effect of a large media cleanup queue was unclear. | [BR-049](business-rules.md#br-049), [BR-050](business-rules.md#br-050) | Check cleanup capacity and scheduling separately. A backlog cannot extend playback permission. | Prior main |
| 258.F | Unsigned or incomplete sessions could enter Progress. | [BR-033](business-rules.md#br-033) | Include only qualifying signed attended results in Progress. | Prior main |
| 258.I | Another bucket could consume the recording expiry batch. | [BR-049](business-rules.md#br-049), [BR-050](business-rules.md#br-050) | Restrict cleanup to the intended recording bucket and purpose. | Prior main |
| 259.12 | Reopening Progress repeated a device share. | [BR-019](business-rules.md#br-019), [BR-027](business-rules.md#br-027) | Recover only the audit record after the user shared a report. | Prior main |
| 259.18 | Multilingual import counted escaped text against the size limit. | [BR-055](business-rules.md#br-055), [BR-056](business-rules.md#br-056) | Count the intended answer bytes including Unicode. | Prior main |
| 259.19 | PDF exports printed question marks in place of Unicode text. | [BR-055](business-rules.md#br-055), [BR-056](business-rules.md#br-056) | Preserve answer text through PDF export. | Prior main |
| 259.29 | The shared PDF differed from preview or an Admin skipped review. | [BR-029](business-rules.md#br-029), [BR-034](business-rules.md#br-034), [BR-047](business-rules.md#br-047) | Require the same reviewed PDF for Admins and other sharers. | Prior main |
| 259.37 | WebM conversion could exceed the 255-character filename limit. | [BR-047](business-rules.md#br-047), [BR-049](business-rules.md#br-049) | Reserve room for the final file extension. | Prior main |
| 260.13 | A lost report-history response was unrecoverable after the last measurement vanished. | [BR-009](business-rules.md#br-009), [BR-027](business-rules.md#br-027) | Recover the original history receipt even after source data changes. | Prior main |
| 260.14 | The PDF parser counted number quotes against the byte limit. | [BR-055](business-rules.md#br-055), [BR-056](business-rules.md#br-056) | Measure the intended payload without serialization overhead. | Prior main |
| C07 | A valid mix of numeric and Unicode form answers can fail the PDF byte check. | [BR-055](business-rules.md#br-055), [BR-056](business-rules.md#br-056) | Count valid mixed text and numeric answers consistently. | Source only |
| C11 | The worksheet and toolbar can each prepare the same audited export. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | One deliberate export can prepare only one audited file set. | Mismatch |
| S05 | A session PDF can use a different name, slot or date from the reviewed preview. | [BR-032](business-rules.md#br-032), [BR-047](business-rules.md#br-047) | Require the exported file to match reviewed printable details. | Mismatch |
| S06 | Back during ZIP preparation was originally unconfirmed. | [BR-047](business-rules.md#br-047) | See R13b for the supported case of leaving during ZIP preparation. | See R13b |
| S15 | A second filename boundary beyond the WebM suffix case was suspected. | [BR-047](business-rules.md#br-047), [BR-049](business-rules.md#br-049) | Verify any distinct filename failure separately from 259.37. | Unverified |
| R01a | After a saved completion or import, reconnect can silently start another audited export. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | A refresh after completion or import must not initiate a new export. | Mismatch |
| R03c | Deselecting and reselecting the same summary can reuse an old PDF and permission check. | [BR-047](business-rules.md#br-047) | Recheck selection, printable content and authority before file handoff. | Mismatch |
| R03d | An already-open recording reaches its seven-day deadline. | [BR-017](business-rules.md#br-017), [BR-049](business-rules.md#br-049), [BR-050](business-rules.md#br-050) | Let an open clip finish after expiry and prevent reopening it. | Prior main |
| R11b | An open export can silently drop a selected clip as it expires. | [BR-047](business-rules.md#br-047), [BR-050](business-rules.md#br-050) | Identify an expired selected clip and require an explicit new selection. | Mismatch |
| R13a | An unrelated profile change can repeat an interrupted health export. | [BR-009](business-rules.md#br-009), [BR-055](business-rules.md#br-055) | An unrelated profile update cannot trigger a second export. | Mismatch |
| R13b | A late ZIP download can start after Back, access loss or a changed session. | [BR-047](business-rules.md#br-047), [BR-051](business-rules.md#br-051) | Cancel stale ZIP handoff on Back, access loss or changed session. | Mismatch |
| R14a | A PDF selection can disappear after unrelated notes or start after the person changes. | [BR-055](business-rules.md#br-055) | Preserve the selection through unrelated notes and bind it to the selected person. | Mismatch |
| R14d | ZIP packing can complete with an earlier PDF after a printable detail changes. | [BR-047](business-rules.md#br-047) | Prevent handoff of obsolete printable details even after ZIP preparation. | Mismatch |
| R16a | Progress can drop Open PDF after unrelated notes arrive or retain it after the report changes. | [BR-046](business-rules.md#br-046), [BR-047](business-rules.md#br-047) | Invalidate a prepared report only for relevant report or authority changes. | Mismatch |

### Insufficient source detail

| Source | Reported observation | Rules | What to check | Earlier evidence |
| --- | --- | --- | --- | --- |
| C12 | The original client reviewer could not establish this report. | Unassigned | Original trigger and expected outcome are missing. Do not infer a new requirement. | Missing detail |
| C17 | The original client reviewer could not establish this report. | Unassigned | Original trigger and expected outcome are missing. Do not infer a new requirement. | Missing detail |
