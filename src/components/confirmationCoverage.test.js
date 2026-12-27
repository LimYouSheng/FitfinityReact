import { globSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const coverage = readFileSync('docs/code-owners/confirmation-coverage.md', 'utf8')

function rows(heading) {
  const table = coverage.split('## ' + heading + '\n')[1].split('\n## ')[0]
  return table.split('\n').filter(line => line.startsWith('| ')).slice(2)
    .map(line => line.split('|').slice(1, -1).map(field => field.trim()))
}

it('counts distinct screens for each documented rule', () => {
  const screens = rows('Screen directory').map(([id]) => id)
  expect(screens.length).toBeGreaterThan(0)
  expect(new Set(screens).size).toBe(screens.length)
  expect(coverage).toContain(`**${screens.length} signed-in screens**`)
  const rules = rows('Shared decisions')
  expect(rules.length).toBeGreaterThan(0)
  for (const [name, count, scope] of rules) {
    const ids = scope === 'All' ? screens : scope.split(/\s+/)
    expect(ids.filter(id => !screens.includes(id)), name).toEqual([])
    expect(ids.length, name).toBe(new Set(ids).size)
    expect(Number(count), name).toBe(ids.length)
  }
})

it('lists direct confirmation callers or explains why they add no business screen', () => {
  const entry = /\buse(?:ActionConfirmation|ClientConfirmation|SessionDecision|ConflictReview)\s*\(|<(?:ConfirmDialog|CreationDialog|ConflictReview|ContactReview)\b/
  const sources = globSync('src/**/*.{js,jsx}', { exclude: ['src/test/**', '**/*.test.*'] })
  const callers = sources.map(path => path.replaceAll('\\', '/')).filter(path => entry.test(readFileSync(path, 'utf8')))
  expect(callers).toContain('src/components/ActionConfirmationProvider.jsx')
  const missing = callers.filter(path => !coverage.includes(`(../../${path})`))
  expect(missing.sort()).toEqual([])
})

const guide = readFileSync('docs/ui-ux/index.md', 'utf8')
const inventory = JSON.parse(readFileSync('tests/visual/oracle/screens.json', 'utf8'))
const guideRows = guide.split('\n').filter(line => line.startsWith('| '))
  .map(line => line.split('|').slice(1, -1).map(field => field.trim()))
const directory = guideRows.filter(([id]) => /^(?:[A-Z]\d+|Shared)$/.test(id))

it('maps each Oracle example to one task or a shared control and keeps the decision IDs', () => {
  const ids = directory.map(([id]) => id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toContain('Shared')
  expect(ids.filter(id => !/^[DG]\d+$/.test(id) && id !== 'Shared')).toEqual(rows('Screen directory').map(([id]) => id))
  const states = directory.flatMap(([, , examples]) => examples === '—' ? [] : examples.split(' ').flatMap(range => {
    const [first, last = first] = range.split('-').map(Number)
    expect(last).toBeGreaterThanOrEqual(first)
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
  }))
  expect(states.sort((a, b) => a - b)).toEqual(inventory.map(row => row.state).sort((a, b) => a - b))
})

it('counts distinct affected tasks for every UI rule including lists and account entry', () => {
  const all = directory.map(([id]) => id).filter(id => id !== 'Shared')
  const signedIn = all.filter(id => !id.startsWith('G'))
  const groups = { All: all, 'Signed in': signedIn, 'Signed in + G2': [...signedIn, 'G2'], Decisions: rows('Screen directory').map(([id]) => id) }
  expect(guide).toContain(`**${all.length} task screens**`)
  expect(guide).toContain(`**Signed in** covers ${signedIn.length}`)
  const rules = guideRows.filter(([name, , , compare]) => compare && !['Behaviour', 'Example', '---'].includes(name))
  expect(rules.length).toBeGreaterThan(0)
  expect(new Set(rules.map(([name]) => name)).size).toBe(rules.length)
  for (const [name, count, scope] of rules) {
    const ids = groups[scope] ?? scope.split(/\s+/)
    expect(ids.filter(id => !all.includes(id)), name).toEqual([])
    expect(new Set(ids).size, name).toBe(ids.length)
    expect(Number(count), name).toBe(ids.length)
  }
})

// One shared editor can occur in multiple tasks. A new caller needs a scope
// review even if an existing rule still adds up arithmetically.
it('matches the UI guide to the live callers of shared fields, lists and help controls', () => {
  const owners = {
    AssessmentPdfExchange: 'C2', ClientDeactivationButton: 'C2', ClientEditableText: 'C2',
    ClientProfileRoute: 'C2', ApiSessionDetailsRoute: 'S1', SessionSummaryExport: 'S1',
    TrainerReactivationButton: 'A4',
    ExerciseTable: 'D6', RemunerationPage: 'P1 P2', ClientGeneralInformation: 'C2',
    ClientAssessments: 'C2', ClientGeneralFields: 'C1 C2', ClientPersonSelect: 'C2',
    FixedWeeklySchedule: 'C2', MatchingTimes: 'C1 C3', ReassignTrainerDialog: 'C2',
    AdminDirectory: 'D1', TrainersPage: 'D2', ClientsPage: 'D3', SessionsPage: 'D4',
    PackagesPage: 'D5', ExerciseLibraryPage: 'D6', ContentManagementPage: 'D7', PayCycleList: 'D8',
    CreateAdminDialog: 'A1', AdminManagementPage: 'A2', AddTrainerPage: 'A3',
    TrainerAssignedClients: 'A4', TrainerDeactivationDialog: 'A4', TrainerAvailabilityEditor: 'A5',
    TrainerGeneralFields: 'A3 A4 A5', TrainerPermissions: 'A3 A4 A5', OwnerProfilePage: 'A6',
    AddClientPage: 'C1', RenewPackageDialog: 'C3', ClientOnboardingForm: 'C1 C3', ClientPackageFields: 'C1 C3', ClientPersonFields: 'C1 C2',
    ClientProfilePage: 'C2', ClientProfileTabs: 'C2', PackageProgress: 'C2', StrengthProgress: 'C2',
    ApiClientReactivationButton: 'C2', ExerciseNamePicker: 'S1', SessionOverview: 'S1',
    DashboardPage: 'M1', MessagesPage: 'M2',
  }
  const paths = globSync('src/features/**/*.jsx', { exclude: ['**/*.test.jsx', '**/ClientReactivationDialog.jsx'] })
  const components = paths.map(path => [path.split(/[\\/]/).at(-1).slice(0, -4), readFileSync(path, 'utf8')])
  function compare(rule, control, callerScopes = {}) {
    const actual = new Set()
    for (const [name, source] of components) {
      if (!control.test(source)) continue
      if (Object.hasOwn(callerScopes, name)) {
        for (const id of callerScopes[name]) actual.add(id)
        continue
      }
      expect(owners, `${rule} used in ${name}`).toHaveProperty(name)
      for (const id of owners[name].split(' ')) actual.add(id)
    }
    const [, , ids] = guideRows.find(([label]) => label === rule)
    expect([...actual].sort(), rule).toEqual(ids.split(' ').sort())
  }
  compare('First interaction after loading', /\buseReviewLifetime\(/, {
    ProfileEmailEditor: ['A2', 'A4', 'A5', 'A6', 'A7'],
    TrainerProfilePage: ['A4', 'A5'],
  })
  compare('Staff identity', /<(?:ProfileEmailEditor|PersonalEmailEditor)\b/, {
    PersonalEmailEditor: [], // Wrapper counted at its Owner and Admin callers.
    StaffAccountPage: ['A7'],
    TrainerProfilePage: ['A4', 'A5'],
  })
  compare('Deactivation', /<(?:DeactivateMenuItem\b|LifecycleAction\s+label=(?:"Deactivate |\{label\}))/, {
    TrainerProfilePage: ['A4'], ApiTrainerDeactivationButton: ['A4'],
    PackagesPage: ['L2'], ApiPackageActionButton: ['C2'], ExerciseLibraryPage: ['L4'],
  })
  compare('Opening record rows', /<RecordRow\b/)
  compare('Couple selection', /<ClientPersonSelect\b/)
  compare('Editable suggestions', /<SuggestionField\b/)
  compare('Selection menus', /<(?:SelectField|StaffPersonalFields)\b/, {
    SignInPage: [], // The account picker is demo-only. Live sign-in uses email.
    ExerciseLibraryPage: ['D6', 'L3', 'L4'],
    ContentManagementPage: ['D7', 'L5', 'L6'],
  })
  compare('Client and package creation', /<ClientOnboardingForm\b/)
  compare('Weekly availability', /<AvailabilityEditor\b/)
  compare('Paged results', /<PaginationControls\b/)
  compare('Directory search', /<DirectorySearch\b/)
  compare('Other searches', /<SearchInput\b/)
  compare('From and To', /<DateFilterField\b/)
  compare('Dates and filters', /<(?:DateField|DateFilterField|StaffPersonalFields)\b/)
  compare('Anchored help', /<(?:ApprovalSetting|SessionCoverHelp)\b/)
  compare('Permission explanations', /<ApprovalSetting\b/)
  compare('Profile links and cover', /<SessionCoverHelp\b/)
})
