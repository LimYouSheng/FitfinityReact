# Fitfinity API contracts

*Documentation review · 26 December 2026, 22:53 SGT*

Choose a workflow to see its rules, permissions, tests and HTTP routes. Each request and response links to its schema.

<!-- inventory -->
62 named operations · 214 HTTP operations across 198 paths · 314 schemas
<!-- /inventory -->

## HTTP endpoint index

<!-- menu -->
### [Identity and staff](identity-and-staff.md)

- [Session and account changes](identity-and-staff.md#session-and-account-changes)
- [Daily authenticator preparation](identity-and-staff.md#daily-authenticator-preparation)
- [Owner and Admin profiles](identity-and-staff.md#owner-and-admin-profiles)
- [Email verification](identity-and-staff.md#email-verification)
- [Staff onboarding](identity-and-staff.md#staff-onboarding)
- [Compatibility and permissions](identity-and-staff.md#compatibility-and-permissions)
- [Trainer details and availability](identity-and-staff.md#trainer-details-and-availability)
- [Trainer deactivation](identity-and-staff.md#trainer-deactivation)
- [Bounded Admin approval reads](identity-and-staff.md#bounded-admin-approval-reads)
- [Approval decisions](identity-and-staff.md#approval-decisions)

### [Clients and packages](clients-and-packages.md)

- [Client activity and attendance](clients-and-packages.md#client-activity-and-attendance)
- [Directory visibility and private notes](clients-and-packages.md#directory-visibility-and-private-notes)
- [Client onboarding and renewal](clients-and-packages.md#client-onboarding-and-renewal)
- [Assessment exchange](clients-and-packages.md#assessment-exchange)
- [Assessment PDFs](clients-and-packages.md#assessment-pdfs)
- [Package command examples](clients-and-packages.md#package-command-examples)
- [Package changes and Undo](clients-and-packages.md#package-changes-and-undo)
- [Reactivation](clients-and-packages.md#reactivation)
- [Client assignment](clients-and-packages.md#client-assignment)
- [Weekly schedules](clients-and-packages.md#weekly-schedules)
- [Progress and report history](clients-and-packages.md#progress-and-report-history)

### [Sessions and media](sessions-and-media.md)

- [Calendar and session details](sessions-and-media.md#calendar-and-session-details)
- [Booking constraints](sessions-and-media.md#booking-constraints)
- [Decision and recovery examples](sessions-and-media.md#decision-and-recovery-examples)
- [Plan review and copy](sessions-and-media.md#plan-review-and-copy)
- [Plan and notes](sessions-and-media.md#plan-and-notes)
- [Evidence and credit integrity](sessions-and-media.md#evidence-and-credit-integrity)
- [Private recording lifecycle](sessions-and-media.md#private-recording-lifecycle)
- [Recording playback](sessions-and-media.md#recording-playback)
- [Exercise library and sharing](sessions-and-media.md#exercise-library-and-sharing)

### [Reporting and operations](reporting-and-operations.md)

- [Session export](reporting-and-operations.md#session-export)
- [Explicit report email (BR-065)](reporting-and-operations.md#explicit-report-email-br-065)
- [Pay review](reporting-and-operations.md#pay-review)
- [Messages and reminders](reporting-and-operations.md#messages-and-reminders)
- [Content management](reporting-and-operations.md#content-management)
- [Dashboard and catalogue reads](reporting-and-operations.md#dashboard-and-catalogue-reads)
- [Clock and service health](reporting-and-operations.md#clock-and-service-health)
<!-- /menu -->

## Domain operation inventory

[Browser services](../../src/services/portalContracts.js) · [Reading the evidence](identity-and-staff.md#reading-the-evidence) · [Notification coverage](../code-owners/notifications.md#operation-inventory)

## Shared rules

The [input checks](../../backend/app/api/validation.py) reject control characters in single-line values. Fields explicitly supporting multiline text allow tabs and line breaks. Search limits are 400 characters for the shared directory, 200 for Admins, 180 for content and exercises, and 100 for sessions and messages. Lengths count Unicode code points. [Search boxes](../../src/components/SearchInput.jsx) enforce the limit when text entry finishes, including composition. Free-text queries accept a pasted tab as a separator. Exact filters continue to reject control characters. Schedule times use ASCII digits in `HH:MM` format.

For [search](../business-rules.md#search-and-displayed-values), compare both sides using the same spacing. The [server](../../backend/app/api/portal_search.py) trims the query and treats repeated spaces and tabs as one separator. Match within the authorised rows before counting or paging. Preserve the original text and the limits above.

[Authentication and recovery](identity-and-staff.md#transport-authority-and-recovery) · [Read caching](identity-and-staff.md#negotiated-reads-and-selector-projections) · [Query measurements](identity-and-staff.md#query-structure-and-local-timings) · [Updating a contract](identity-and-staff.md#updating-a-contract) · [Business rules](../business-rules.md)

## Request and response schema index

<!-- definitions -->
[Full OpenAPI contract](../../backend/contracts/openapi.json#L1) · [Schema definitions](../../backend/contracts/openapi.json#L3)
<!-- /definitions -->
