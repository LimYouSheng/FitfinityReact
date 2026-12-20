const access = ['Changes take effect immediately.', 'These actions are unavailable.']
export const permissionHelp = {
  'Add and Edit Clients': [
    ['Add clients and update their details.'],
    'The staff member can do this directly.', 'Client creation and detail changes are unavailable.',
    'Health forms have a separate permission.',
  ],
  'Manage Health Forms': [
    ['Fill in forms, save drafts and complete them.', 'Export one or all 11 fillable health forms.', 'Review and import completed PDFs.'],
    'The staff member can edit, complete, import and export forms.', 'Saved forms are read-only. No import or export.',
    'Import replaces every answer, including blanks. Each imported form returns to Draft.',
  ],
  'Manage Client Packages': [
    ['Add or renew a client’s package.', 'Manage eligible package sessions and change the package’s active status.'],
    'The staff member can manage client packages.', 'The staff member cannot change client packages.',
    'The package catalogue has a separate permission.',
  ],
  'Deactivate and Reactivate Clients': [
    ['Deactivate a client or reactivate an eligible inactive client.', 'Review affected packages and sessions before confirming.'],
    ...access, 'The client’s history is retained.',
  ],
  'Add and Edit Trainers': [
    ['Create Trainer profiles and send invitations.', 'Update Trainer details and qualifications.'],
    ...access, 'Rates, permissions and authenticator resets have separate controls.',
  ],
  'Change Package Trainer': [
    ['Assign a different Trainer to a purchased package.', 'Review affected upcoming sessions before confirming.'],
    ...access, 'For a single session, change its Trainer in the session schedule.',
  ],
  'Deactivate and Reactivate Trainers': [
    ['Deactivate a Trainer’s account.', 'Reactivate an eligible Trainer and restore access.'],
    ...access, 'Deactivation preserves past session records.',
  ],
  'Manage Schedules': [
    ['Update Trainer availability.', 'Reschedule or postpone a session.', 'Change the Trainer for one session.', 'Edit a client’s fixed weekly schedule.'],
    ...access, 'Time conflicts are always checked.',
  ],
  'Manage Sessions and Schedules': [
    ['Edit fixed weekly schedules.', 'Reschedule, postpone or reassign sessions.', 'Edit exercise plans, results and summaries.', 'Acknowledge sessions.', 'Share progress reports, session PDFs and recordings.'],
    ...access,
    'Sharing requires a separate tap.',
  ],
  'Manage Package Catalogue': [
    ['Create and edit package templates.', 'Choose which packages are available for new purchases.'],
    ...access, 'Existing purchases keep their agreed terms.',
  ],
  'Manage Exercise Library': [
    ['Add or update exercises and their media.', 'Deactivate exercises to remove them from new plans.'],
    ...access, 'Uploading a file alone does not publish the exercise.',
  ],
  'Manage Content': [
    ['Edit content and save drafts.', 'Publish changes to the content staff see.'],
    ...access,
  ],
  'Manage Trainer Rates': [
    ['View and edit peak and off-peak session rates.', 'Set rates when adding a Trainer.'],
    'The Admin can access and update rate settings.', 'The Admin cannot view or change rate settings.',
    'Remuneration totals may still reveal a rate if pay access is enabled.',
  ],
  'Manage Remuneration': [
    ['View pay cycles and individual session amounts.', 'Approve ready Trainers individually or with Approve All.'],
    'The Admin can view and approve pay.', 'The Admin cannot open Remuneration.',
    'A Trainer is ready once every session in the cycle is complete.',
  ],
  'Manage Trainer Permissions': [
    ['Open Permissions on Trainer profiles.', 'Choose which actions each Trainer can perform.'],
    'The Admin can change Trainer permissions.', 'The Admin can view permissions only.',
    'Enabling this does not change any Trainer’s current settings.',
  ],
  'Reset Trainer Authenticators': [
    ['Verify the Trainer’s identity.', 'Confirm the reset with the Admin’s own authenticator code.'],
    'The Admin can reset a Trainer’s authenticator.', 'The Admin cannot reset authenticators.',
    'The Trainer sets up a new authenticator at the next sign-in.',
  ],
}
