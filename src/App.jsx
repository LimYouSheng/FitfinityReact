import usePortalActions from './hooks/usePortalActions.js'
import { CreationReturn, useCreationDestination } from './hooks/useCreationReturn.js'
import { setInstallName } from './app/installPrompt.js'
import { forgetDevice } from './app/deviceNotifications.js'
import { useMessageAlerts } from './hooks/useMessageAlerts.js'
import { messageVisibleTo } from './app/messageInbox.js'
import { batchApprovalNotice, withMessage } from './app/actionNotifications.js'
import { CreationDialog } from './components/ConfirmDialog.jsx'
import ResourceReadiness from './app/ResourceReadiness.js'
import { PORTAL_NAVIGATION } from './hooks/usePortalData.js'
import FailureFeedback from './components/FailureFeedback.jsx'
import { BeforeVerification } from './components/AppUpdateGate.jsx'
import DailyMfaScreen from './features/account/DailyMfaScreen.jsx'
import { pageResources, resourceEnabled } from './app/portalResources.js'
import LoadingIndicator from './components/LoadingIndicator.jsx'
import AdminManagementPage from './features/staff/AdminManagementPage.jsx'
import SessionsRoute from './features/sessions/SessionsRoute.jsx'
import ProfileSaveRecovery from './components/ProfileSaveRecovery.jsx'
import ExerciseLibraryRecovery from './features/exercises/ExerciseLibraryRecovery.jsx'
import { EXERCISE_EDIT_LABEL } from './app/exerciseCatalog.js'
import ApiRemunerationRoute from './features/remuneration/ApiRemunerationRoute.jsx'
import ApiTrainerProfileEntry from './features/trainers/ApiTrainerProfileEntry.jsx'
import RemunerationRecovery from './features/remuneration/RemunerationRecovery.jsx'
import ProgressReportRecovery from './features/clients/ProgressReportRecovery.jsx'
import ClientWeeklyScheduleRecovery from './features/clients/ClientWeeklyScheduleRecovery.jsx'
import TrainerDeactivationRecovery from './features/trainers/TrainerDeactivationRecovery.jsx'
import ClientAssignmentRecovery from './features/clients/ClientAssignmentRecovery.jsx'
import TrainerAvailabilityRecovery from './features/trainers/TrainerAvailabilityRecovery.jsx'
import ClientReactivationRecovery from './features/clients/ClientReactivationRecovery.jsx'
import ClientDeactivationRecovery from './features/clients/ClientDeactivationRecovery.jsx'
import ClientRenewalRecovery from './features/clients/ClientRenewalRecovery.jsx'
import MessageReadRecovery from './features/messages/MessageReadRecovery.jsx'
import ApiContentWorkspace from './features/content/ApiContentWorkspace.jsx'
import CreationRecovery from './components/CreationRecovery.jsx'
import CreateAdminDialog, { AdminCreationRecovery } from './features/staff/CreateAdminDialog.jsx'
import { adminAllows, canAddClient, managesOperations, canViewRemuneration } from './app/permissions.js'
import ContentManagementPage from './features/content/ContentManagementPage.jsx'
import PackagesPage from './features/setup/PackagesPage.jsx'
import { packageDefinitions, activePackages } from './app/packages.js'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import AppShell from './components/AppShell.jsx'
import DeviceOrientationLock from './components/DeviceOrientationLock.jsx'
import DashboardPage from './features/dashboard/DashboardPage.jsx'
import ClientsPage from './features/clients/ClientsPage.jsx'
import AddClientPage from './features/clients/AddClientPage.jsx'
import ClientProfileRoute from './features/clients/ClientProfileRoute.jsx'
import ApiClientProfileEntry from './features/clients/ApiClientProfileEntry.jsx'
import TrainersPage from './features/trainers/TrainersPage.jsx'
import AddTrainerPage from './features/trainers/AddTrainerPage.jsx'
import TrainerProfileRoute from './features/trainers/TrainerProfileRoute.jsx'
import ExerciseLibraryPage from './features/exercises/ExerciseLibraryPage.jsx'
import MessagesPage, { MessageInbox } from './features/messages/MessagesPage.jsx'
import { MESSAGE_CATEGORIES } from './features/messages/messageFilters.js'
import RemunerationPage from './features/remuneration/RemunerationPage.jsx'
import UnavailablePage from './features/placeholders/UnavailablePage.jsx'
import OwnerProfilePage from './features/owner/OwnerProfilePage.jsx'
import useSwipeBack from './hooks/useSwipeBack.js'
import useAppNavigation from './hooks/useAppNavigation.js'
import { PageState } from './hooks/usePageState.js'
import useZoomLock from './hooks/useZoomLock.js'
import { isTemporaryCover } from './app/sessionCover.js'
import { visibleClientsForUser } from './app/status.js'
import { PortalDataProvider } from './components/PortalDataProvider.jsx'
import usePortalData from './hooks/usePortalData.js'
import SignInPage from './features/account/SignInPage.jsx'
import StaffAccountPage from './features/account/StaffAccountPage.jsx'
import ChangePasswordPage from './features/account/ChangePasswordPage.jsx'
import { visibleSessionsForUser } from './app/sessionRules.js'
import { useEditGuard } from './components/EditGuardProvider.jsx'
import { useNotifications } from './components/NotificationProvider.jsx'
import { exerciseNotification } from './app/actionNotifications.js'

export default function App({ services }) {
  return <PortalDataProvider services={services}><DeviceOrientationLock /><PortalRoot /></PortalDataProvider>
}

function PortalRoot() {
  const [viewRevision, setViewRevision] = useState(0)
  const expireView = useCallback(() => setViewRevision(current => current + 1), [])
  const { snapshot, loading, refresh, resumeSessionChecks, services, adminCreation, clientCreation, trainerCreation } = usePortalData()
  const role = snapshot?.user?.role
  useEffect(() => { if (!loading) setInstallName(role) }, [loading, role])
  if (loading) return <main className="account-loading"><LoadingIndicator variant="page" label={navigator.onLine === false ? 'Checking your connection…' : 'Loading staff portal…'} caption={navigator.onLine === false ? 'Checking your connection…' : undefined} /></main>
  const workspaceUserId = snapshot?.user?.id ?? adminCreation?.ownerId ?? clientCreation?.ownerId ?? trainerCreation?.ownerId
  if (workspaceUserId) {
    const locked = snapshot?.dailyMfa && snapshot.dailyMfa.state !== 'ready'
    return <>
      <div hidden={Boolean(locked)} inert={Boolean(locked)}>
        {snapshot?.data && <PortalWorkspace key={`${workspaceUserId}/${snapshot.user?.role}/${snapshot.sessionGeneration}/${viewRevision}`} userId={workspaceUserId} onViewExpired={expireView} />}
      </div>
      {locked && <BeforeVerification key={`${workspaceUserId}/${snapshot.sessionGeneration}`} hasWorkspace={Boolean(snapshot.data)}>
        <DailyMfaScreen name={snapshot.user?.name} state={snapshot.dailyMfa.state} hasWorkspace={Boolean(snapshot.data)} services={services} onUnlocked={() => refresh({ waitForBackground: true })} />
      </BeforeVerification>}
    </>
  }
  if (!snapshot) return <PortalUnavailable />
  const realAuth = snapshot.capabilities?.realAuthentication
  if (!snapshot.user) return <SignInPage accounts={snapshot.accounts} demoPassword={snapshot.demoPassword} policy={snapshot.policy.password} authNotice={snapshot.authNotice}
    onSignIn={async credentials => { const result = await services.auth.signIn(credentials); if (!realAuth) await refresh(); return result }}
    onChallenge={realAuth ? services.auth.challenge : undefined} onForgotPassword={realAuth ? services.auth.forgotPassword : undefined}
    onResetPassword={realAuth ? services.auth.resetPassword : undefined} onAuthenticated={refresh} onPasswordEntry={resumeSessionChecks} />
  return null
}

function PortalUnavailable({ recovery = 'admin' }) {
  const { error, errorCode, refresh, adminCreation, clientCreation, trainerCreation } = usePortalData()
  const unavailable = ['MAINTENANCE', 'SERVICE_UNAVAILABLE', 'service_unavailable'].includes(errorCode)
  const checkingConnection = errorCode === 'NETWORK_ERROR' || navigator.onLine === false
  useEffect(() => {
    if (!unavailable) return
    let checking = false
    const timer = setInterval(async () => {
      if (checking || document.hidden || navigator.onLine === false) return
      checking = true
      try { await refresh() } catch { /* The current failure still owns the screen. */ }
      finally { checking = false }
    }, 15000)
    return () => clearInterval(timer)
  }, [unavailable, refresh])
  if (unavailable) return <main className="account-loading"><section className="maintenance-state" role="status">
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 6.5 17.5 10l4-4a6 6 0 0 1-7.8 7.7L6 21.4a2.4 2.4 0 0 1-3.4-3.4l7.7-7.7A6 6 0 0 1 18 2.5Z"/>
      <path d="m5 19 .1-.1"/>
    </svg>
    <h1>{errorCode === 'MAINTENANCE' ? 'Maintenance in progress' : 'Temporarily unavailable'}</h1>
    <p>{errorCode === 'MAINTENANCE' ? 'We’re updating OneFitfinity.' : 'OneFitfinity may be undergoing maintenance.'} We’ll reconnect automatically.</p>
  </section>{recovery === 'trainer' && trainerCreation ? <CreationRecovery creation={trainerCreation} noun="trainer" /> : recovery === 'client' && clientCreation ? <CreationRecovery creation={clientCreation} /> : adminCreation && <AdminCreationRecovery creation={adminCreation} />}</main>
  return <main className={checkingConnection ? 'account-loading' : 'account-entry'}><FailureFeedback error={{ message: error, code: errorCode }} reading retained={checkingConnection} />{checkingConnection && <LoadingIndicator variant="page" label="Checking your connection…" caption="Checking your connection…" />}{recovery === 'trainer' && trainerCreation ? <CreationRecovery creation={trainerCreation} noun="trainer" /> : recovery === 'client' && clientCreation ? <CreationRecovery creation={clientCreation} /> : adminCreation && <AdminCreationRecovery creation={adminCreation} />}</main>
}

function PortalWorkspace({ userId, onViewExpired }) {
  const { snapshot, adminCreation, clientCreation, trainerCreation } = usePortalData()
  // Same-account background failures preserve the mounted page and navigation.
  const { clear } = useNotifications()
  const navigation = useAppNavigation(userId, clear, onViewExpired)
  const creatingAdmin = ['owner-profile/create-admin', 'admins/new'].includes(navigation.path)
  const wasCreatingAdmin = useRef(false)
  useEffect(() => {
    const previous = adminCreation?.getSnapshot()
    // An automatic return remounts this workspace. Retain the original key if a write is unresolved.
    if (!creatingAdmin && (wasCreatingAdmin.current || !previous?.submitted || previous.created)) adminCreation?.reset()
    wasCreatingAdmin.current = creatingAdmin
  }, [creatingAdmin, adminCreation])
  useEffect(() => {
    if (navigation.path !== 'clients/new' && !clientCreation?.getSnapshot().form?.submitted) clientCreation?.reset()
  }, [navigation.path, clientCreation])
  useEffect(() => {
    if (navigation.path !== 'trainers/new' && !trainerCreation?.getSnapshot().form?.submitted) trainerCreation?.reset()
  }, [navigation.path, trainerCreation])
  if (!snapshot) return <PortalUnavailable recovery={navigation.path === 'clients/new' ? 'client' : navigation.path === 'trainers/new' ? 'trainer' : 'admin'} />
  // The provider already recorded this outage. Reporting it again after render
  // can invalidate a retry started on the first offline frame.
  return <StaffPortal navigation={navigation} />
}

function StaffPortal({ navigation }) {
  useZoomLock()
  const { guardNavigation, activeEdit } = useEditGuard()
  const { runAction, notify, clear } = useNotifications()
  const { snapshot, noConnection, readPath, refresh: refreshData, services, today, adminCreation, clientCreation, trainerCreation } = usePortalData()
  // A committed save stays successful even if its follow-up refresh fails.
  // Read recovery retains the page; do not invite duplicate writes.
  const reload = () => refreshData().catch(() => null)
  const { refreshConfirmed } = usePortalActions()
  const { user, data: db, policy } = snapshot
  const apiMode = snapshot.capabilities?.apiBackedWorkflows === true
  const clientCreationEnabled = adminAllows(user, 'clientCreation') && (!apiMode || (snapshot.capabilities?.clientCreation === true && typeof services.previewClientMatches === 'function'))
  const trainerCreationEnabled = adminAllows(user, 'trainerCreation') && (!apiMode || snapshot.capabilities?.trainerCreation === true)
  const packageReadOnly = !adminAllows(user, 'packageCatalogue') || (apiMode && snapshot.capabilities?.packageWrites !== true)
  const enabledRoutes = apiMode ? ['dashboard', 'account', 'clients', ...(snapshot.capabilities?.exerciseLibraryWorkflows ? ['exercises'] : []), ...(snapshot.capabilities?.remunerationWorkflows ? ['remuneration'] : []), ...(snapshot.capabilities?.sessionReads ? ['sessions'] : []), ...(snapshot.capabilities?.personalMessages ? ['messages'] : []), ...(managesOperations(user) ? ['trainers', 'packages', ...(snapshot.capabilities?.contentWorkflows ? ['content'] : []), ...(user.role === 'owner' ? ['owner-profile', 'admins'] : [])] : ['my-profile']), 'change-password'] : undefined
  const [accountBusy, setAccountBusy] = useState(false)
  const switchingAccount = useRef(false)
  const { clientService, trainerService, exerciseLibraryService, packageService, messageService, requestService, remunerationService } = services
  const { path, navigate, goBack, replacePath, canGoBack, pageState } = navigation
  const creationReturn = useCreationDestination(navigation, services, snapshot.capabilities?.readCaching, refreshData)
  // The workspace stays mounted behind daily verification. Retire its
  // shortcuts on lock, and ignore a response from an old login or page.
  const sessionNotices = useRef(null)
  const locked = Boolean(snapshot.dailyMfa && snapshot.dailyMfa.state !== 'ready')
  useLayoutEffect(() => {
    if (locked) clear()
    else sessionNotices.current = path
    return () => { sessionNotices.current = null }
  }, [clear, locked, path])
  const sessionSaved = (message, messageId) => {
    if (sessionNotices.current !== path) return
    notify(withMessage({ message }, messageId, snapshot.capabilities?.personalMessages && navigate))
  }
  const previousPath = useRef(readPath ?? path)
  useEffect(() => {
    if (previousPath.current === path) return
    previousPath.current = path
    window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path } }))
  }, [path])
  // An unselected week follows today's business date, even across midnight.
  const calendarState = pageState.values.calendar ?? { mode: 'week' }
  const setCalendarState = next => {
    pageState.setValue('calendar', next, calendarState)
    if (snapshot.capabilities?.readCaching) window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: 'dashboard', calendar: next, reselect: next.mode === calendarState.mode && next.date === calendarState.date } }))
  }

  const switchUser = id => guardNavigation(async () => {
    if (switchingAccount.current || id === user.id) return
    switchingAccount.current = true
    setAccountBusy(true)
    try {
      await runAction(() => services.auth.switchDemoIdentity({ userId: id }), null)
      clear(); replacePath('dashboard'); await reload()
    } catch { /* The shared notification reports the failed account change. */ }
    finally { switchingAccount.current = false; setAccountBusy(false) }
  })
  const signOut = () => guardNavigation(async () => {
    try { await runAction(() => services.auth.signOut(), null) } catch { return }
    void forgetDevice(deviceAlerts?.binding).catch(() => {})
    clear(); await reload()
  }, {
    title: 'Sign out?', confirmLabel: 'Sign Out', cancelLabel: 'Cancel', className: 'security-confirmation',
    message: activeEdit ? 'Signing out will discard your unsaved changes.' : 'You’ll need to sign in again on this device.',
  })
  const reset = () => guardNavigation(async () => {
    try { await runAction(() => services.reset(), null) } catch { return }
    clear(); notify({ tone: 'warning', message: 'Demo data reset.' })
    replacePath('dashboard'); await reload()
  })
  const libraryExercises = db.exerciseLibrary ?? []

  const clients = db.clients
  const trainers = db.trainers
  const sessions = useMemo(() => db.sessions ?? [], [db.sessions])
  const sessionClients = useMemo(() => [...clients, ...(db.sessionClients ?? []).filter(c => !clients.some(full => full.id === c.id))], [clients, db.sessionClients])
  const sessionTrainers = useMemo(() => [...trainers, ...(db.sessionTrainers ?? []).filter(t => !trainers.some(full => full.id === t.id))], [trainers, db.sessionTrainers])
  const messages = db.messages ?? []
  const deviceAlerts = useMessageAlerts({
    services, identity: locked ? null : user.id + '/' + snapshot.sessionGeneration,
    enabled: !locked && (!apiMode || Boolean(snapshot.capabilities?.personalMessages)),
    demo: apiMode ? null : messages.filter(message => messageVisibleTo(user, message)), navigate, refresh: refreshData, editing: Boolean(activeEdit),
  })
  const messageById = id => messages.find(message => message.id === id) ?? snapshot.homeSummary?.renewals.find(message => message.id === id)

  const parts = path.split('/').filter(Boolean)
  const route = parts[0] || 'dashboard'
  const detailId = parts[1] ?? null
  const calendarDay = route === 'dashboard' && detailId === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(parts[2] ?? '') ? parts[2] : null
  const creatingAdmin = ((route === 'owner-profile' && detailId === 'create-admin') || (route === 'admins' && detailId === 'new')) && user.role === 'owner'
  const creatingClient = route === 'clients' && detailId === 'new'
  const creatingTrainer = route === 'trainers' && detailId === 'new'

  const selectedClient = useMemo(() => {
    if (route !== 'clients' || !detailId || creatingClient) return null
    const client = clients.find(row => row.id === detailId)
    if (!apiMode && isTemporaryCover(user, client, sessions)) return { ...client, temporaryCover: true }
    return visibleClientsForUser(user, clients).find(row => row.id === detailId) ?? null
  }, [apiMode, clients, sessions, creatingClient, detailId, route, user])

  const selectedTrainer = useMemo(
    () =>
      route === 'trainers' && detailId
        ? trainers.find(item => item.id === detailId) ?? null
        : null,
    [trainers, detailId, route],
  )

  const selfTrainer =
    user.role === 'trainer'
      ? trainers.find(item => item.id === user.trainerId)
      : null

  const backFallback = parts.length > 1
    ? (route === 'clients' && parts[2] === 'progress' ? `clients/${detailId}${parts[3] ? '/progress' : ''}` : route === 'remuneration' && parts[2] && managesOperations(user) ? `remuneration/${detailId}` : route)
    : 'dashboard'
  const back = () => goBack(backFallback)
  useSwipeBack({ enabled: canGoBack && !creatingAdmin && !creatingClient && !creatingTrainer, onBack: back, routeKey: `${user.id}/${path}`,
    surface: calendarDay ? '.calendar-day-dialog' : '.portal-main' })

  const openClient = id => navigate(`clients/${id}`)
  const [creationName, setCreationName] = useState('')
  const [creationOrigin, setCreationOrigin] = useState(null)
  const beginCreation = path => {
    setCreationOrigin(route)
    setCreationName('')
    navigate(path)
  }
  const openAddClient = () => beginCreation('clients/new')
  const openTrainer = id => navigate(`trainers/${id}`)
  const openAddTrainer = () => beginCreation('trainers/new')
  const openSession = id => navigate(`sessions/${id}`)

  const messageInboxProps = {
    user,
    timeZone: policy.timeZone,
    messages,
    contentEntries: db.contentEntries,
    exercises: libraryExercises,
    packages: packageDefinitions(db),
    clients,
    trainers,
    sessions,
    onResolveRequest: async (id, decision, expectedVersion, reviewed) => {
      const message = reviewed ?? messageById(id)
      const result = await runAction(() => requestService.resolve({ id: apiMode ? message?.requestId : id, decision, ...(apiMode ? { expectedVersion: expectedVersion ?? message?.requestVersion } : {}) }), {
        tone: decision === 'approved' ? 'success' : 'warning',
        message: decision === 'approved' ? 'Request approved.' : 'Request rejected.',
      })
      await refreshConfirmed()
      return result
    },
    onCancelRequest: async (id, reviewed) => {
      const result = await runAction(() => requestService.cancel({ id, ...(apiMode ? { expectedVersion: (reviewed ?? messages.find(message => message.requestId === id))?.requestVersion } : {}) }), { message: 'Request cancelled.' })
      await refreshConfirmed()
      return result
    },
    onDismissRenewal: async (id, reviewed) => {
      const result = await runAction(() => messageService.dismissRenewal({ id, ...(apiMode ? { expectedClientVersion: reviewed?.renewalClientVersion ?? clients.find(client => client.id === (reviewed ?? messageById(id))?.clientId)?.version } : {}) }), { message: 'Renewal follow-up removed.' })
      await refreshConfirmed()
      return result
    },
    onMarkRead: async (id, reviewed) => {
      await runAction(() => messageService.markRead({ id, ...(apiMode ? { expectedVersion: (reviewed ?? messageById(id))?.version } : {}) }), null)
      await reload()
    },
    onUndo: async (id, receiptOnly = false) => {
      const result = await runAction(() => messageService.undo(receiptOnly ? { id, receiptOnly } : { id }), { message: 'Upcoming sessions restored.' })
      await reload()
      return result
    },
    onMarkUnread: async (id, reviewed) => {
      await runAction(() => messageService.markUnread({ id, ...(apiMode ? { expectedVersion: (reviewed ?? messageById(id))?.version } : {}) }), { tone: 'info', message: 'Message marked as unread.' })
      await reload()
    },
    onOpenRelated: ({ type, id }) => {
      if (type === 'content') navigate(`content/${id}`, { replace: true })
      if (type === 'package') navigate(`packages/${id}`, { replace: true })
      if (type === 'exercise') navigate(`exercises/${id}`, { replace: true })
      if (type === 'remuneration') navigate(`remuneration/${id}`, { replace: true })
      if (type === 'client') navigate(`clients/${id}`, { replace: true })
      if (type === 'session') navigate(`sessions/${id}`, { replace: true })
      if (type === 'trainer') navigate(managesOperations(user) ? `trainers/${id}` : 'my-profile', { replace: true })
    },
  }

  let page

  const dashboard = <DashboardPage
      renewals={<MessageInbox {...messageInboxProps} readPage={snapshot.capabilities?.readCaching ? services.readInboxPage : undefined} revision={snapshot.serverAt} {...(snapshot.homeSummary ? { messages: snapshot.homeSummary.renewals, totalCount: snapshot.homeSummary.renewalCount } : {})} embedded category="renewals" onViewAll={() => navigate('messages/renewals')} />}
      state={calendarState} onState={setCalendarState} user={user}
      sessions={visibleSessionsForUser(user, sessions, clients)} clients={sessionClients} trainers={sessionTrainers}
      selectedDay={calendarDay} onOpenDay={day => navigate(`dashboard/day/${day}`, { preserveView: true })} onCloseDay={() => goBack('dashboard')}
      today={today} onOpenSession={id => navigate(`sessions/${id}`, { replace: Boolean(calendarDay) })}
      onAddClient={openAddClient} onAddTrainer={openAddTrainer}
    />
  if (apiMode && (!enabledRoutes.includes(route) || (creatingClient && !clientCreationEnabled) || (creatingTrainer && !trainerCreationEnabled) || (route === 'packages' && detailId === 'new' && packageReadOnly) || (route === 'clients' && parts[2] && !(snapshot.capabilities?.sessionOutcomeWrites && parts[2] === 'progress' && parts.length <= 4)))) {
    page = <UnavailablePage message="This workflow is not available yet." />
  } else if (creatingClient && (apiMode ? clientCreationEnabled : canAddClient(user, trainers))) {
    page = (
      <AddClientPage onName={setCreationName}
        saveDisabled={snapshot.checkingClientGrants === true}
        packageAllowed={apiMode && user.role === 'trainer' ? snapshot.canManagePackages === true : undefined}
        today={today}
        user={user}
        clients={clients}
        sessions={sessions}
        policy={policy}
        packages={activePackages(db)}
        trainers={trainers}
        onCancel={() => goBack('clients')}
        recovery={apiMode ? clientCreation : undefined}
        previewMatches={apiMode ? services.previewClientMatches : undefined}
        onCreate={async draft => creationReturn.prepare('clients', await runAction(() => clientService.create({ draft }), null))}
        onCreated={(id, result) => creationReturn.reveal('clients', result ?? { id })}
      />
    )
  } else if (route === 'clients' && apiMode && snapshot.progressReportPending) {
    page = <ProgressReportRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.progressReportPending} services={services} />
  } else if (route === 'clients' && apiMode && snapshot.clientRenewalPending) {
    page = <ClientRenewalRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.clientRenewalPending} services={services} />
  } else if (route === 'clients' && apiMode && snapshot.clientWeeklySchedulePending) {
    page = <ClientWeeklyScheduleRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.clientWeeklySchedulePending} services={services} />
  } else if (route === 'clients' && apiMode && snapshot.clientAssignmentPending) {
    page = <ClientAssignmentRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.clientAssignmentPending} services={services} />
  } else if (route === 'clients' && apiMode && snapshot.packageReactivationPending) {
    page = <ClientReactivationRecovery packageMode key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.packageReactivationPending} services={services} />
  } else if (route === 'clients' && apiMode && snapshot.clientReactivationPending) {
    page = <ClientReactivationRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.clientReactivationPending} services={services} />
  } else if (route === 'clients' && apiMode && snapshot.clientDeactivationPending) {
    page = <ClientDeactivationRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.clientDeactivationPending} services={services} />
  } else if (route === 'clients' && detailId && apiMode && (snapshot.capabilities?.readCaching || (!selectedClient && user.role === 'trainer' && services.readDirectoryPage))) {
    page = <ApiClientProfileEntry subject={detailId} parts={parts} navigate={navigate} openSession={openSession} />
  } else if (route === 'clients' && selectedClient) {
    page = (
      <ClientProfileRoute key={selectedClient.id} selectedClient={selectedClient}
        parts={parts} navigate={navigate} goBack={goBack} openSession={openSession} />
    )
  } else if (route === 'clients' && detailId) {
    page = <UnavailablePage message="This client is unavailable for your account." />
  } else if (route === 'clients') {
    page = (
      <ClientsPage
        readPage={snapshot.capabilities?.readCaching ? services.readDirectoryPage : undefined} revision={snapshot.serverAt}
        user={user}
        clients={clients}
        trainers={trainers}
        onOpen={openClient}
        onAdd={clientCreationEnabled ? openAddClient : undefined}
        creationAllowed={apiMode ? clientCreationEnabled : undefined}
      />
    )
  } else if (creatingTrainer && trainerCreationEnabled && managesOperations(user)) {
    page = (
      <AddTrainerPage onName={setCreationName}
        recovery={apiMode ? trainerCreation : undefined}
        realAuthentication={snapshot.capabilities?.realAuthentication === true}
        viewer={user}
        policy={policy}
        trainers={trainers}
        onCancel={() => goBack('trainers')}
        onCreate={async draft => creationReturn.prepare('trainers', await runAction(() => trainerService.create({ draft }), null))}
        onCreated={(id, result) => creationReturn.reveal('trainers', result ?? { id })}
      />
    )
  } else if (route === 'trainers' && apiMode && snapshot.trainerDeactivationPending) {
    page = <TrainerDeactivationRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.trainerDeactivationPending} services={services} />
  } else if (route === 'trainers' && managesOperations(user) && detailId && snapshot.capabilities?.readCaching) {
    page = <ApiTrainerProfileEntry subject={detailId} ownerMode navigate={navigate} openClient={openClient} />
  } else if (
    route === 'trainers' &&
    managesOperations(user) &&
    selectedTrainer
  ) {
    page = <TrainerProfileRoute key={selectedTrainer.id} trainer={selectedTrainer} ownerMode navigate={navigate} goBack={goBack} openClient={openClient} />
  } else if (route === 'trainers' && managesOperations(user)) {
    page = <TrainersPage readPage={snapshot.capabilities?.readCaching ? services.readDirectoryPage : undefined} revision={snapshot.serverAt} trainers={trainers} onOpen={openTrainer} onAdd={trainerCreationEnabled ? openAddTrainer : undefined} />
  } else if (route === 'my-profile' && apiMode && snapshot.trainerAvailabilityPending) {
    page = <TrainerAvailabilityRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.trainerAvailabilityPending} services={services} />
  } else if (route === 'my-profile' && user.role === 'trainer' && snapshot.capabilities?.readCaching) {
    page = <ApiTrainerProfileEntry subject={user.trainerId} ownerMode={false} navigate={navigate} openClient={openClient} />
  } else if (
    route === 'my-profile' &&
    user.role === 'trainer' &&
    selfTrainer
  ) {
    page = <TrainerProfileRoute key={selfTrainer.id} trainer={selfTrainer} ownerMode={false} navigate={navigate} goBack={goBack} openClient={openClient} />
  } else if (route === 'sessions') {
    page = <SessionsRoute detailId={detailId} clients={sessionClients} trainers={sessionTrainers}
      navigate={navigate} openClient={openClient} onChangeSaved={sessionSaved} />
  } else if (route === 'messages') {
    page = apiMode && snapshot.requestResolutionPending ? <MessageReadRecovery key={`${user.id}/${snapshot.sessionGeneration}/resolution`} pending={snapshot.requestResolutionPending} services={services} resolution /> : apiMode && snapshot.requestCancellationPending ? <MessageReadRecovery key={`${user.id}/${snapshot.sessionGeneration}/cancellation`} pending={snapshot.requestCancellationPending} services={services} cancellation /> : apiMode && snapshot.renewalDismissalPending ? <MessageReadRecovery key={`${user.id}/${snapshot.sessionGeneration}/renewal`} pending={snapshot.renewalDismissalPending} services={services} renewal /> : apiMode && snapshot.messageReadPending ? <MessageReadRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.messageReadPending} services={services} /> : (
      <MessagesPage sharedUnread={Boolean(snapshot.capabilities?.readCaching)}
        key={`${user.id}/${snapshot.sessionGeneration}`}
        readPage={snapshot.capabilities?.readCaching ? services.readInboxPage : undefined} revision={snapshot.serverAt}
        unreadCount={snapshot.capabilities?.readCaching ? snapshot.unreadCount ?? snapshot.homeSummary?.unread : undefined}
        adminApprovalServices={apiMode && managesOperations(user) ? services : undefined}
        {...messageInboxProps}
        {...(apiMode ? { ...(!snapshot.capabilities.requestResolutionWrites ? { onResolveRequest: undefined } : {}), ...(!snapshot.capabilities.requestCancellationWrites ? { onCancelRequest: undefined } : {}), ...(!snapshot.capabilities.packageActionWrites ? { onUndo: undefined } : {}), ...(!snapshot.capabilities.renewalDismissalWrites ? { onDismissRenewal: undefined } : {}) } : {})}
        category={MESSAGE_CATEGORIES.some(item => item.key === detailId && (item.key !== 'remuneration' || canViewRemuneration(user))) ? detailId : 'all'}
        onCategoryChange={category => navigate(category === 'all' ? 'messages' : `messages/${category}`, { preserveView: true })}
      />
    )
  } else if (route === 'remuneration' && !canViewRemuneration(user)) {
    page = <UnavailablePage message="Remuneration is unavailable for this account." />
  } else if (route === 'remuneration' && apiMode && snapshot.remunerationPending) {
    page = <RemunerationRecovery pending={snapshot.remunerationPending} services={services} />
  } else if (route === 'remuneration' && apiMode) {
    page = <ApiRemunerationRoute cycleKey={detailId} trainerId={parts[2]} onNavigate={(next, options) => navigate(next, { ...options, preserveView: true })} onOpenSession={openSession} />
  } else if (route === 'remuneration') {
    page = <RemunerationPage
      key={user.id}
      user={user}
      views={db.remunerationViews}
      apiApprovalRecovery={apiMode}
      policy={policy}
      cycleKey={detailId}
      trainerId={parts[2]}
      onNavigate={(next, options) => navigate(next, { ...options, preserveView: true })}
      onOpenSession={openSession}
      onApproveAll={async intent => {
        await runAction(() => remunerationService.approveAll(intent), batchApprovalNotice(intent))
        await reload()
      }}
      onApprove={async (cycle, trainer, revision) => {
        await runAction(() => remunerationService.approve({ cycle, trainerId: trainer, revision }), { message: 'Remuneration approved.' })
        await reload()
      }}
    />
  } else if (route === 'exercises' && apiMode && snapshot.exerciseLibraryPending && activeEdit !== EXERCISE_EDIT_LABEL &&
      services.peekRecovery?.({ resource: 'exercises' })?.pending !== false) {
    // A focus snapshot can predate a confirmed upload. Only show recovery while it is unresolved.
    page = <ExerciseLibraryRecovery key={`${user.id}/${snapshot.sessionGeneration}`} pending={snapshot.exerciseLibraryPending} services={services} onRecovered={saved => navigate(`exercises/${saved.id}`, { replace: true })} />
  } else if (route === 'exercises') {
    page = <ExerciseLibraryPage readPage={snapshot.capabilities?.readCaching ? services.readCataloguePage : undefined} revision={snapshot.serverAt} apiRecovery={apiMode} categories={policy.exerciseCategories ?? []} key={user.id} user={user} exercises={libraryExercises} detailId={detailId}
      onNavigate={navigate} onBack={() => goBack('exercises')} onLoadMedia={id => exerciseLibraryService.loadMedia({ id })}
      onSave={async options => {
        const saved = await runAction(() => exerciseLibraryService.save(options), options.id ? saved => exerciseNotification(libraryExercises.find(item => item.id === options.id), saved) : null)
        if (!options.id) return creationReturn.prepare('exercises', saved)
        await reload()
        return saved
      }}
    />
  } else if (route === 'packages' && managesOperations(user)) {
    page = <PackagesPage readPage={snapshot.capabilities?.readCaching ? services.readCataloguePage : undefined} revision={snapshot.serverAt} readOnly={packageReadOnly} policy={policy} key={detailId ?? 'list'} packages={packageDefinitions(db)} selectedId={detailId} onNavigate={navigate} onBack={() => goBack('packages')} onSaved={reload}
      onSave={async options => {
        const saved = await runAction(() => packageService.save(options), options.id ? { tone: options.draft.status === 'inactive' ? 'warning' : 'success',
          message: options.draft.status === 'inactive' ? 'Package deactivated.' : 'Package saved.' } : null)
        if (!options.id) return creationReturn.prepare('packages', saved)
        return saved
      }} />
  } else if (route === 'packages') {
    page = <div className="page-head"><div><h1>Packages</h1><p>Package setup is available to the owner.</p></div></div>
  } else if (route === 'admins' && user.role === 'owner') {
    page = <AdminManagementPage viewerRole={user.role}
      emailAuth={user.role === 'owner' && snapshot.capabilities?.trainerEmailVerification && snapshot.capabilities?.trainerEmailWrites ? services.auth : undefined}
      canCorrectEmail={snapshot.capabilities?.trainerEmailCorrections} demo={snapshot.capabilities?.demoControls} key={`${user.id}/${snapshot.sessionGeneration}`} services={services} readPage={snapshot.capabilities?.readCaching ? services.readAdminPage : undefined} readRevision={snapshot.serverAt} creating={creatingAdmin} selectedId={creatingAdmin ? undefined : detailId} today={today} onNavigate={navigate} onCreate={() => navigate('admins/new')} />
  } else if (route === 'change-password') {
    page = <ChangePasswordPage key={`${user.id}/${snapshot.sessionGeneration ?? 'demo'}`} policy={policy.password} onBack={() => goBack('dashboard')} onSave={async draft => { await runAction(() => services.auth.changePassword(draft), null) }} />
  } else if (route === 'owner-profile' && user.role === 'owner') {
    page = <OwnerProfilePage key={`${user.id}/${snapshot.sessionGeneration ?? 'demo'}`} user={user} cachedProfile={snapshot.accountReads?.profile} cachedEmailChange={snapshot.accountReads?.emailChange} services={services} today={today} emailAuth={apiMode && snapshot.capabilities?.trainerEmailWrites ? services.auth : undefined} canCorrectEmail={snapshot.capabilities?.trainerEmailCorrections} onSaved={refreshConfirmed} />
  } else if (route === 'owner-profile') {
    page = <UnavailablePage message="This profile is available to the owner." />
  } else if (route === 'content' && managesOperations(user)) {
    page = apiMode ? <ApiContentWorkspace readOnly={!adminAllows(user, 'content')} key={`${user.id}/${snapshot.sessionGeneration}`} services={services} readPage={snapshot.capabilities?.readCaching ? services.readContentPage : undefined} revision={snapshot.serverAt} generation={snapshot.sessionGeneration} detailId={detailId} onNavigate={navigate} onBack={() => goBack('content')} /> : <ContentManagementPage readOnly={!adminAllows(user, 'content')} entries={db.contentEntries} detailId={detailId} onNavigate={navigate} onBack={() => goBack('content')} onSave={async options => { const result = await runAction(() => services.contentService.save(options), options.id ? { message: 'Content saved.' } : null); if (!options.id) return creationReturn.prepare('content', result); await reload(); return result }} />
  } else if (route === 'account' || (apiMode && !snapshot.capabilities?.sessionReads && route === 'dashboard')) {
    page = <StaffAccountPage key={`${user.id}/${snapshot.sessionGeneration ?? 'demo'}`} user={user} adminContact={snapshot.adminContact} profile={route === 'account'}
      emailAuth={apiMode ? services.auth : undefined} cachedEmailChange={snapshot.accountReads?.emailChange}
      canCorrectEmail={snapshot.capabilities?.trainerEmailCorrections} onSaved={reload} onNavigate={navigate} onSignOut={signOut} busy={accountBusy} />
  } else if (route === 'dashboard') {
    page = dashboard
  } else {
    page = <UnavailablePage />
  }

  if (page?.type === AddClientPage || page?.type === AddTrainerPage) {
    const kind = creatingClient ? 'Client' : 'Trainer'
    const close = () => goBack(creatingClient ? 'clients' : 'trainers')
    const readPage = snapshot.capabilities?.readCaching ? services.readDirectoryPage : undefined
    const background = creationOrigin === 'dashboard' ? dashboard : creatingClient
      ? <ClientsPage readPage={readPage} revision={snapshot.serverAt} user={user} clients={clients} trainers={trainers} onOpen={openClient} onAdd={openAddClient} />
      : <TrainersPage readPage={readPage} revision={snapshot.serverAt} trainers={trainers} user={user} onAdd={openAddTrainer} />
    page = <>
      <div inert>{background}</div>
      <CreationDialog open title={`Add ${kind}${creationName ? ' · ' + creationName : ''}`} className="add-purchase new-person"
        onCancel={close}>
        {page}
      </CreationDialog>
    </>
  }

  return (
    <CreationReturn value={creationReturn}><PageState.Provider value={pageState}><AppShell
      accountBusy={accountBusy}
      noConnection={noConnection}
      enabledRoutes={enabledRoutes}
      routePath={path}
      demoControls={snapshot.capabilities?.demoControls === true}
      user={user}
      users={db.users}
      userId={user.id}
      route={route}
      canGoBack={canGoBack}
      onBack={back}
      messages={messages}
      unreadCount={snapshot.unreadCount ?? snapshot.homeSummary?.unread}
      onRoute={navigate}
      deviceAlerts={deviceAlerts}
      onSignOut={signOut}
      onUserChange={switchUser}
      onReset={reset}
    >
      <ProfileSaveRecovery />
      <PortalResourceContent path={path} snapshot={snapshot}>{page}</PortalResourceContent>
      {creatingAdmin && adminCreation && <CreateAdminDialog today={today} creation={adminCreation} realAuthentication={snapshot.capabilities?.realAuthentication === true}
        onClose={() => goBack('admins')} onCreated={record => creationReturn.reveal('admins', record)}
        onCreate={async (body, key) => creationReturn.prepare('admins', await runAction(() => services.staffService.createAdmin({ body, requestKey: key }), null))} />}
    </AppShell></PageState.Provider></CreationReturn>
  )
}


/** Unavailable route prerequisites get local loading/error UI; loaded content stays mounted. */
function PortalResourceContent({ path, snapshot, children }) {
  const required = pageResources(path).filter(name => resourceEnabled(name, snapshot.capabilities))
  return <ResourceReadiness value={snapshot.resources}>
    {required.filter(name => snapshot.resources?.[name]?.error).map(name => <FailureFeedback key={name} error={{ message: snapshot.resources[name].error, code: snapshot.resources[name].errorCode }} reading retained />)}
    {children}
  </ResourceReadiness>
}
