import { ConfirmationCheckScope } from '../../components/ConfirmDialog.jsx'
import SearchInput from '../../components/SearchInput.jsx'
import MessageChanges from './MessageChanges.jsx'
import { messageCopy } from './messageCopy.js'
import { rejectedReview } from '../../app/rejectedReview.js'
import { onOverlayTraversal } from '../../app/historyTraversal.js'
import AdminApprovalInbox from './AdminApprovalInbox.jsx'
import ListHeading, { ListCount } from '../../components/ListHeading.jsx'
import { businessClock } from '../../app/clock.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { inboxQuery, inboxPageKey } from '../../services/apiPortalInbox.js'
import usePendingResource from '../../hooks/usePendingResource.js'
import { PortalData } from '../../hooks/usePortalData.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { messageVisibleTo } from '../../app/messageInbox.js'
import { canViewRemuneration } from '../../app/permissions.js'
import { managesOperations } from '../../app/permissions.js'
import usePageState from '../../hooks/usePageState.js'
import RequestStatusBadge from './RequestStatusBadge.jsx'
import RequestReview from './RequestReview.jsx'
import RenewalDismissal from './RenewalDismissal.jsx'
import { canDismissRenewal } from '../../app/renewals.js'
import MessageUndo from './MessageUndo.jsx'
import { requestTypes } from '../../app/requestTypes.js'
import { useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import StatusBadge from '../../components/StatusBadge.jsx'
import Panel from '../../components/Panel.jsx'
import useSwipeBack from '../../hooks/useSwipeBack.js'
import ModalPortal, { useBackdropDismiss } from '../../components/ModalPortal.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import DateFilterField from '../../components/DateFilterField.jsx'
import SelectField from '../../components/SelectField.jsx'
import usePagination from '../../hooks/usePagination.js'
import { filterMessages, messageCategory, MESSAGE_CATEGORIES } from './messageFilters.js'
import { orderMessages } from './messageOrdering.js'
import { relatedMessageLinks } from './messageLinks.js'
import { formatDayMonth, formatTimestamp } from '../../utils/date.js'

function MessageTitle({ message, user, embedded }) {
  const copy = embedded ? null : messageCopy(message, user)
  const title = embedded ? message.title.replace(/^Renewal follow-up(?: ·|:)\s*/i, '') || message.title : copy.heading
  return <div className="message-title-content">
    <button type="button" className="message-title-button" aria-label={'Open ' + message.title}
      aria-describedby={copy?.sentence ? 'summary-' + message.id : undefined}
      title={embedded ? message.title : undefined}>
      <strong>{title}</strong>
      {copy?.sentence && <span className="message-summary" id={'summary-' + message.id}>{copy.sentence}</span>}
    </button>
  </div>
}

function MessageText({ message, copy, reviewing }) {
  if (message.request) {
    // Historical requests retain their structured comparison and decision controls.
    const body = message.body
    if (!body || ['Please review this change.', 'The booking stays unchanged until approval.'].includes(body)) return null
    return <p>{reviewing && body.startsWith('Requested by ') ? body.split('\n')[0] : body}</p>
  }
  const { sentence, details } = copy
  return <>
    {sentence && <p>{sentence}</p>}
    <MessageChanges kind={message.kind} details={details} />
  </>
}

function ReminderDetails({ message, timeZone = 'Asia/Singapore' }) {
  const details = message.body?.match(/^\d+ \/ \d+ sessions? used\n(\d+ sessions? remaining)\nExpiry · (\d{2}\/\d{2}\/\d{4})(?:\n|$)/)
  if (details) return <><span>{details[1]}</span><span>Expiry · {details[2]}</span></>
  const value = message.createdAt
  const date = new Date(value)
  if (!value || !Number.isFinite(date.getTime())) return null
  const day = businessClock(date, timeZone).date
  const today = businessClock(new Date(), timeZone).date
  const age = Date.parse(today) - Date.parse(day)
  const label = age === 0 ? 'Today' : age === 86400000 ? 'Yesterday'
    : formatDayMonth(day)
  return <time dateTime={value} title={formatTimestamp(value, timeZone)}>{label}</time>
}

export default function MessagesPage({ category, onCategoryChange, sharedUnread = false, ...props }) {
  const pending = usePendingResource('inbox')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [localCategory, setLocalCategory] = useState('all')
  const [pageCount, setPageCount] = useState(null)
  const { readPage, revision } = props
  const onUnreadCount = useCallback(count => setPageCount({ readPage, revision, count }), [readPage, revision])
  const unread = sharedUnread ? props.unreadCount : (pageCount?.readPage === readPage && pageCount?.revision === revision ? pageCount?.count : undefined) ?? props.unreadCount ?? props.messages.filter(message => messageVisibleTo(props.user, message) && !message.read).length
  return <>
    <MessageInbox {...props} filtersOpen={filtersOpen} heading={(label) => <ListHeading icon="messages" as="h1" title="Messages">
      <button type="button" aria-expanded={filtersOpen} aria-controls="inbox-filters" className="filter-toggle" aria-label="Message filters" onClick={() => setFiltersOpen(!filtersOpen)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M2 7h4m5 0h11M2 17h11m5 0h4"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg>
        {!filtersOpen && label && <span>{label}</span>}
      </button>
      <ListCount count={unread} unit="new" plural="new" pending={sharedUnread ? unread === undefined : pending} label="Unread messages" />
    </ListHeading>} onUnreadCount={onUnreadCount} category={category ?? localCategory} onCategoryChange={onCategoryChange ?? setLocalCategory} />
  </>
}

export function MessageInbox({
  heading, filtersOpen, adminApprovalServices,
  embedded = false,
  category = 'all',
  onCategoryChange,
  onViewAll,
  user,
  timeZone,
  messages: initialMessages,
  readPage,
  revision,
  onUnreadCount,
  totalCount,
  clients = [],
  trainers = [],
  sessions = [],
  exercises = [],
  contentEntries = [],
  packages = [],
  onMarkRead,
  onMarkUnread,
  onResolveRequest,
  onCancelRequest,
  onUndo,
  onDismissRenewal,
  onOpenRelated,
}) {
  const legacyPending = usePendingResource('inbox')
  const portal = useContext(PortalData)
  const scope = JSON.stringify([user.id, user.role, portal?.snapshot?.sessionGeneration])
  const [renewalStates, setRenewalStates] = useState({})
  const [openedMessage, setOpenedMessage] = useState(null)
  const [selectedId, setSelectedId] = useState(() =>
    history.state?.fitfinityOverlay === 'message'
      ? history.state?.messageId ?? null
      : null
  )
  const receipts = useRef(new Map())
  const [reading, setReading] = useState([])
  const mounted = useRef(false)
  const closingMessage = useRef(false)
  const markingUnread = useRef(new Set())
  const [unreadIds, setUnreadIds] = useState([])
  const unreadBusy = unreadIds.includes(selectedId)
  const [messageError, setMessageError] = useState('')
  const [query, setQuery] = usePageState('MessagesPage.query', '')
  const [fromDate, setFromDate] = usePageState('MessagesPage.fromDate', '')
  const [toDate, setToDate] = usePageState('MessagesPage.toDate', '')
  const filters = [category !== 'all' && MESSAGE_CATEGORIES.find(item => item.key === category)?.label, query.trim() && 'Search', (fromDate || toDate) && 'Dates'].filter(Boolean)
  const filterSummary = filters.length > 1 ? filters.length + ' filters' : filters[0]
  const direct = useResourcePage({ subject: selectedId }, `message/${selectedId ?? ''}`, selectedId ? readPage : undefined, revision, inboxQuery, inboxPageKey, 0, true)
  const [readTab, showRead] = usePageState('messages.readTab', null)
  const maximumPins = 110 // 110 UUIDs and separators fit the 4,096-character inbox query limit.
  const pinKey = 'fitfinity.messageFlags.' + user.id
  const [flags, setFlags] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(pinKey))
      if (Array.isArray(saved) && saved.every(id => typeof id === 'string')) return { pinKey, ids: [...new Set(saved)].slice(0, maximumPins) }
    } catch { /* Private browsing can disable storage. */ }
    return { pinKey, ids: [] }
  })
  const pins = flags.pinKey === pinKey ? flags.ids : []
  const togglePin = id => {
    if (!pins.includes(id) && pins.length >= maximumPins) {
      setMessageError('Unpin a message before pinning another. You can pin up to 110 messages.')
      return
    }
    setMessageError('')
    const ids = pins.includes(id) ? pins.filter(value => value !== id) : [id, ...pins]
    setFlags({ pinKey, ids })
    try { localStorage.setItem(pinKey, JSON.stringify(ids)) }
    catch { setMessageError('Pinned messages will only be retained in this view.') }
  }
  const pinned = pins.filter(id => /^[a-f0-9-]{36}$/i.test(id)).join(',')
  const resetKey = `${readTab}|${pinned}|${user.id}|${category}|${query}|${fromDate}|${toDate}`
  const remote = useResourcePage({ category, query, start: fromDate, end: toDate, read: readTab, pinned }, resetKey, embedded ? undefined : readPage, revision, inboxQuery, inboxPageKey, 120000)
  const messages = remote ? remote.items : initialMessages
  const pending = remote ? remote.pending : legacyPending
  useEffect(() => { if (remote?.error?.resourceDenied) onUnreadCount?.(undefined); else if (remote?.unread !== undefined) onUnreadCount?.(remote.unread) }, [remote?.unread, remote?.error?.resourceDenied, onUnreadCount])

  const userMessages = useMemo(
    () => orderMessages(messages.filter(message => messageVisibleTo(user, message)).map(message => renewalStates[message.id] ? { ...message, renewalStatus: renewalStates[message.id] } : message)),
    [messages, user, renewalStates],
  )
  const visible = useMemo(
    () => filterMessages(userMessages, { query, from: fromDate, to: toDate, category, timeZone, user }),
    [category, fromDate, query, toDate, userMessages, timeZone, user],
  )

  // The list can observe a changed receipt while its popup is still open.
  // Keep detail-only links and permission evidence on the authorized subject.
  const selectedDetail = useMemo(() => {
    if (!direct) return null
    const detail = direct.items[0]
    const row = detail && userMessages.find(item => item.id === detail.id)
    const newer = row && (remote?.observedAt ?? remote?.validatedAt) > (direct.observedAt ?? direct.validatedAt)
    return { value: newer ? { ...detail, ...row } : detail, error: direct.error }
  }, [direct, remote, userMessages])
  // Marking read can move this row off-page before its direct read finishes.
  // Keep the opened control mounted, but never retain it across an access denial.
  const sameMessage = openedMessage?.scope === scope && openedMessage.message.id === selectedId
  const checkingDetail = direct?.authorityPending || (direct?.pending && sameMessage && openedMessage.revision !== revision)
  const opened = sameMessage && (user.role !== 'trainer' || openedMessage.revision === revision ||
    (checkingDetail && (openedMessage.message.undo || openedMessage.message.request))) ? openedMessage.message : null
  const selected = useMemo(() => readPage && selectedId ? selectedDetail?.value ?? (selectedDetail?.error?.resourceDenied ? null : userMessages.find(message => message.id === selectedId) ?? opened) ?? { id: selectedId, loading: !selectedDetail?.error, unavailable: Boolean(selectedDetail?.error), title: 'Message unavailable', body: '' } : userMessages.find(message => message.id === selectedId) ?? null, [readPage, selectedId, selectedDetail, userMessages, opened])
  const proposalId = adminApprovalServices && managesOperations(user) && ['admin_operation_request', 'admin_operation_decision'].includes(selected?.kind)
    ? /^Request ([a-f0-9-]{36})\./i.exec(selected.body)?.[1] : null
  const relatedLinks = useMemo(
    () => {
      // A roster retained from before a handoff cannot authorize navigation.
      // Wait for the server's current links on a connected Trainer account.
      if (readPage && user.role === 'trainer' && (checkingDetail || !Array.isArray(selectedDetail?.value?.relatedLinks))) return []
      const links = relatedMessageLinks(selected, { user, clients, trainers, sessions, exercises, packages, contentEntries })
      if (!selected?.request) return links
      return [...links].sort((left, right) => Number(left.type === 'session') - Number(right.type === 'session'))
    },
    [checkingDetail, clients, contentEntries, exercises, packages, readPage, selected, selectedDetail, sessions, trainers, user],
  )
  const inTab=visible.filter(m=>embedded||readTab===null||Boolean(m.read)===readTab).sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))||Date.parse(b.createdAt)-Date.parse(a.createdAt))
  const pagination = usePagination(inTab, resetKey, 'pagination', remote)
  // The server has already searched and paged the recipient's copy.
  const displayed = embedded ? visible.slice(0, 3) : pagination.items
  useEffect(() => {
    mounted.current = true
    const syncOverlay = () => {
      handleBack()
      closingMessage.current = false
      if (history.state?.fitfinityOverlay === 'message') {
        setSelectedId(history.state.messageId ?? null)
      } else {
        setSelectedId(null)
      }
    }

    const unsubscribe = onOverlayTraversal(syncOverlay)
    return () => { mounted.current = false; unsubscribe() }
  }, [])

  const openMessage = message => {
    if (history.state?.fitfinityOverlay === 'message') return
    const overlayId = crypto.randomUUID()
    setMessageError('')
    history.pushState({
      ...history.state,
      fitfinity: true,
      fitfinityDepth: (history.state?.fitfinityDepth ?? 0) + 1,
      fitfinityOverlay: 'message',
      fitfinityOverlayId: overlayId,
      messageId: message.id,
    }, '', location.href)
    setOpenedMessage({ scope, revision, message })
    setSelectedId(message.id)
  }

  const markOnClose = useCallback((message, overlayId) => {
    if (!message || message.read || message.loading || message.unavailable || markingUnread.current.has(message.id)) return

    // Coalesce a rapid reopen of this receipt without delaying other messages.
    const pending = receipts.current
    let receipt = pending.get(message.id)
    if (!receipt) {
      const mark = async () => onMarkRead(message.id, ...(readPage ? [message] : []))
      receipt = mark().finally(() => {
        pending.delete(message.id)
        if (mounted.current) setReading([...pending.keys()])
      })
      pending.set(message.id, receipt)
      setReading([...pending.keys()])
    }
    return receipt.catch(error => {
      if (rejectedReview(error)) return
      if (mounted.current && (!history.state?.fitfinityOverlayId || history.state.fitfinityOverlayId === overlayId)) {
        setMessageError(error.message || 'Could not mark the message as read.')
      }
    })
  }, [onMarkRead, readPage])

  const handleBack = useEffectEvent(() => {
    if (!closingMessage.current) markOnClose(selected)
  })
  const closeMessage = useCallback(() => {
    if (!closingMessage.current) markOnClose(selected, history.state?.fitfinityOverlayId)
    if (history.state?.fitfinityOverlay === 'message') {
      if (closingMessage.current) return
      closingMessage.current = true
      history.back()
    } else {
      setSelectedId(null)
    }
  }, [selected, markOnClose])

  const ownsPopup = (id, overlayId) => mounted.current && !closingMessage.current &&
    history.state?.fitfinityOverlay === 'message' && history.state.messageId === id &&
    history.state.fitfinityOverlayId === overlayId
  const retirePopup = (id, overlayId) => {
    if (!ownsPopup(id, overlayId)) return
    closingMessage.current = true
    setSelectedId(null)
    history.back()
  }
  const submitMessage = async operation => {
    const overlayId = history.state?.fitfinityOverlayId
    try { return await operation() }
    catch (error) {
      // Retire only the rejected review. Closing it must not submit a second
      // receipt or remove another message opened while the request ran.
      if (rejectedReview(error)) retirePopup(selectedId, overlayId)
      throw error
    }
  }
  const decisionContext = (message, options) => options ? [message, options] : readPage ? [message] : []
  const dismissRenewal = async (id, reviewed, options) => {
    const overlayId = history.state?.fitfinityOverlayId
    const result = await submitMessage(() => onDismissRenewal(id, ...decisionContext(reviewed, options)))
    if (!mounted.current) return
    setRenewalStates(current => ({ ...current, [id]: result?.renewalStatus ?? 'removed' }))
    if (!ownsPopup(id, overlayId)) return
    // Removal and the personal receipt are separate writes. An immediate
    // reload after automatic close must not interrupt the receipt preflight.
    await markOnClose(reviewed, overlayId)
    retirePopup(id, overlayId)
  }
  const removeAction = message => {
    const client = clients.find(client => client.id === message.clientId)
    // Keep the owner mounted long enough to explain a follow-up that has
    // closed elsewhere. A withdrawn grant still removes it immediately.
    const closed = message.kind === 'renewal' && ['renewed', 'removed'].includes(message.renewalStatus)
    if (!onDismissRenewal || (!closed && !canDismissRenewal(user, message, client))) return null
    return <RenewalDismissal key={`${user.id}:${message.id}`} message={message} closed={closed}
      clientVersion={message.renewalClientVersion ?? client?.version}
      disabled={Boolean(readPage && (direct?.pending || !message.renewalClientVersion))}
      onDismiss={(id, options) => dismissRenewal(id, message, options)} />
  }

  const markSelectedUnread = async () => {
    if (!selected || markingUnread.current.has(selected.id)) return
    const messageId = selected.id
    const overlayId = history.state?.fitfinityOverlayId
    markingUnread.current.add(messageId)
    setUnreadIds([...markingUnread.current])
    setMessageError('')
    try {
      await submitMessage(() => onMarkUnread(messageId, ...(readPage ? [selected] : [])))
      // Suppress automatic read on popstate even if the refreshed unread row
      // has rendered before the history traversal. Leave newer popups alone.
      if (ownsPopup(messageId, overlayId)) closeMessage()
    } catch (error) {
      if (rejectedReview(error)) return
      if (mounted.current && (!history.state?.fitfinityOverlayId || history.state.fitfinityOverlayId === overlayId)) {
        setMessageError(error.message || 'Could not mark the message unread.')
      }
    } finally {
      markingUnread.current.delete(messageId)
      if (mounted.current) setUnreadIds([...markingUnread.current])
    }
  }

  const openRelated = link => {
    setSelectedId(null)
    markOnClose(selected)
    onOpenRelated(link)
  }

  const dismissMessage = useBackdropDismiss(closeMessage)
  useSwipeBack({
    enabled: Boolean(selected),
    onBack: closeMessage,
    routeKey: `${user.id}/${selectedId ?? ''}`,
    surface: '.message-detail-modal',
  })

  const selectedCopy = selected && !selected.loading ? messageCopy(selected, user) : null
  const reviewing = selected && requestTypes.includes(selected.request?.type) &&
    (managesOperations(user) || selected.request.trainerId === user.trainerId)
  const readLabel = selected?.read ? 'Mark as Unread' : 'Mark as Read'
  const readAction = selected && (
    <button data-action-size="message" type="button" className="secondary-button"
      disabled={unreadBusy || reading.includes(selected.id) || selected.loading || selected.unavailable}
      onClick={selected.read ? markSelectedUnread : closeMessage}>
      {unreadBusy || reading.includes(selected.id) ? <BusyLabel>{readLabel}</BusyLabel> : readLabel}
    </button>
  )

  return (
    <>
      <Panel className={embedded ? 'list-panel dashboard-renewals' : 'list-panel record-panel message-panel'}>
        {heading?.(filterSummary)}
        {embedded ? <ListHeading icon="renewals" title="Renewals">
          <ListCount count={totalCount ?? visible.length} unit="follow-up" pending={pending} label="Total renewal follow-ups" className="renewal-count" />
        </ListHeading> : null}
        {!selected && messageError && <FailureFeedback error={messageError} />}
        {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
        {!embedded && <div role="tablist" className="inbox-sections" aria-label="Read status">{[null,false,true].map(item=><button type="button" role="tab" key={String(item)} aria-selected={readTab===item} onClick={()=>showRead(item)}>{item===null?'All':item?'Read':'Unread'}</button>)}</div>}
        {!embedded && filtersOpen && <div id="inbox-filters" className="message-search-controls" aria-label="Message filters">
          <label><span className="filter-label">Category</span>
          <SelectField aria-label="Message category" value={category} onChange={event => onCategoryChange(event.target.value)}>
            {MESSAGE_CATEGORIES.filter(item => item.key !== 'remuneration' || canViewRemuneration(user)).map(item => <option key={item.key} value={item.key}>{item.key==='all'?'All categories':item.label}</option>)}
          </SelectField></label>
          <label>
            <span className="filter-label">Search</span>
            <SearchInput autoComplete="off"
              aria-label="Search messages" limit={100}
              value={query}
              onQuery={setQuery}
              placeholder="Search messages"
            />
          </label>

          <DateFilterField
            label="From"
            hint="Start date"
            ariaLabel="Messages from date"
            value={fromDate}
            max={toDate}
            onChange={setFromDate}
          />

          <DateFilterField
            label="To"
            hint="End date"
            ariaLabel="Messages to date"
            value={toDate}
            min={fromDate}
            onChange={setToDate}
          />
        </div>}

        <div className="message-title-list" aria-label={embedded ? 'Renewal messages' : 'Message list'}>
          {pending && !displayed.length && <article aria-busy="true" className={`message-title-row message-title-grid ${embedded ? 'message-title-preview' : ''}`}>

            <div className="message-title-content"><button type="button" className="message-title-button" disabled aria-label="Loading message"><strong><LoadingIndicator label="Loading message…" /></strong></button></div>
            {embedded && <span className="reminder-date"><LoadingIndicator label="Loading reminder date…" /><ControlIcon name="next" /></span>}
            {!embedded && <span className="message-title-time"><LoadingIndicator label="Loading message date and time…" /></span>}
            {!embedded && <span className="message-approval-status"><StatusBadge><LoadingIndicator label="Loading message status…" /></StatusBadge></span>}
          </article>}
          {displayed.map(message => (
            <article
              key={message.id}
              className={`message-title-row message-title-grid ${embedded ? 'message-title-preview ' : ''}${message.read ? 'read' : 'unread'}`}
              aria-description={message.read ? 'Read' : 'Unread'}
              onClick={() => openMessage(message)}
            >
              {!embedded && <button type="button" className="flag-action" aria-pressed={pins.includes(message.id)} title={pins.includes(message.id)?'Unpin message':'Pin message'} aria-label={(pins.includes(message.id)?'Unpin ':'Pin ')+message.title} onClick={event=>{event.stopPropagation();togglePin(message.id)}}><svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" fill={pins.includes(message.id)?'currentColor':'none'}><path d="M5 21V4m0 0c5-4 9 4 15 0v10c-6 4-10-4-15 0z"/></svg></button>}
              <MessageTitle message={message} user={user} embedded={embedded} />

              {embedded && <span className="reminder-date"><ReminderDetails message={message} timeZone={timeZone} /><ControlIcon name="next" /></span>}
              {!embedded && <time className="message-title-time" dateTime={message.createdAt}>
                {formatTimestamp(message.createdAt, timeZone)}
              </time>}

              {!embedded && <div className="message-approval-status">
                {message.renewalStatus && message.renewalStatus !== 'active'
                  ? <StatusBadge className="renewal-closed-status">{message.renewalStatus === 'renewed' ? 'Renewed' : 'Removed from renewals'}</StatusBadge>
                  : <RequestStatusBadge message={message} />}
                {message.undo && <MessageUndo key={`${user.id}:${message.undo.id}`} message={message} timeZone={timeZone} statusOnly />}
              </div>}


            </article>
          ))}

          {!pending && !displayed.length && (
            <div className="empty">
              {embedded ? 'No renewal messages.' : filters.length ? 'No messages match these filters.' : 'No messages.'}
            </div>
          )}
        </div>

        {embedded ? <button type="button" className="renewal-view-all" onClick={onViewAll} aria-label="View All Renewals">
          View all renewals <ControlIcon name="next" />
        </button> : <PaginationControls {...pagination} onPage={pagination.setPage} />}
      </Panel>

      {selected && (
        <ConfirmationCheckScope pending={checkingDetail}><ModalPortal>
          <div
            className="modal-backdrop"
            role="presentation"
            {...dismissMessage}
          >
            <section
              className={`modal-card message-detail-modal${reviewing ? ' message-review' : ''}`}
              role="dialog"
              onClick={event => event.stopPropagation()}
              aria-modal="true"
              aria-label={selected.loading ? 'Message' : selected.title}
              onKeyDown={event => {
                if (event.key !== 'Escape' || event.defaultPrevented || reviewing || unreadBusy ||
                  event.target.closest('[role="dialog"]') !== event.currentTarget) return
                event.preventDefault()
                event.stopPropagation()
                closeMessage()
              }}
            >
              <div className="modal-head">
                <h2>{selected.loading ? <LoadingIndicator label="Loading message title…" /> : selectedCopy.heading}</h2>
                {reviewing && <RequestStatusBadge message={selected} />}

                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close message"
                  onClick={closeMessage}
                >
                  <ControlIcon name="close" />
                </button>
              </div>

              <div className="modal-body message-detail-body">
                <div className="message-detail-meta">
                  <span>{selected.loading ? <LoadingIndicator label="Loading message time…" /> : formatTimestamp(selected.createdAt, timeZone)}</span>

                  {messageCategory(selected) === 'renewals' && (
                    <StatusBadge tone="amber">Renewal</StatusBadge>
                  )}

                  {reviewing ? readAction : <RequestStatusBadge message={selected} />}
                </div>

                {selectedDetail?.error && <FailureFeedback error={selectedDetail.error} onRecover={direct?.retry} reading retained />}
                {selected.loading ? <LoadingIndicator label="Loading message content…" /> :
                  proposalId ? <AdminApprovalInbox key={proposalId} subject={proposalId} services={adminApprovalServices} user={user} /> :
                    <MessageText message={selected} copy={selectedCopy} reviewing={reviewing} />}
                {selected.cancelledAt && selected.cancelledBy && <p>
                  Cancelled by {selected.cancelledBy.name} · <time dateTime={selected.cancelledAt}>{formatTimestamp(selected.cancelledAt, timeZone)}</time>
                </p>}
                {relatedLinks.length > 0 && (
                  <nav className="message-related" aria-label="Related records">
                    {relatedLinks.map(link => {
                      const [kind, ...parts] = link.label.split(' · ')
                      const role = link.type === 'trainer' && selected.request?.type === 'session_trainer'
                        ? link.id === selected.request.previousTrainerId ? 'Original trainer' : link.id === selected.request.replacementTrainerId ? 'Replacement' : kind
                        : kind
                      const label = link.type === 'session' && parts.length > 1 && relatedLinks.some(item => item.type === 'client' && item.label === 'Client · ' + parts.slice(0, -1).join(' · '))
                        ? parts.at(-1) : parts.join(' · ')
                      return <button type="button" className="message-related-item" key={`${link.type}-${link.id}`}
                        aria-label={link.label} onClick={() => openRelated(link)}>
                        <span>{role}</span><strong>{label}</strong><ControlIcon name="next" />
                      </button>
                    })}
                  </nav>
                )}
                {reviewing && (
                  <RequestReview key={selected.id} message={selected} trainers={trainers} sessions={sessions}
                    onResolve={managesOperations(user) && onResolveRequest ? (id, decision, version, options) => submitMessage(() => onResolveRequest(id, decision, version, ...decisionContext(selected, options))) : undefined}
                    onCancel={onCancelRequest && user.role === 'trainer' && selected.request.trainerId === user.trainerId ? (id, options) => submitMessage(() => onCancelRequest(id, ...decisionContext(selected, options))) : undefined} />
                )}
                {reviewing && messageError && <FailureFeedback error={messageError} />}
                {selected.undo && <MessageUndo key={`${user.id}:${selected.undo.id}`} message={selected} timeZone={timeZone}
                  onUndo={onUndo && ((...args) => args[1]?.receiptOnly ? onUndo(...args) : submitMessage(() => onUndo(...args)))} />}
              </div>
              {!reviewing && <div className="modal-actions message-popup-actions">
                {messageError && <FailureFeedback error={messageError} />}
                <div className="message-popup-buttons">
                  {removeAction(selected)}
                  {selected.renewalStatus && selected.renewalStatus !== 'active' && <StatusBadge className="renewal-closed-status">{selected.renewalStatus === 'renewed' ? 'Renewed' : 'Removed from renewals'}</StatusBadge>}
                  {readAction}
                </div>
              </div>}
            </section>
          </div>
        </ModalPortal></ConfirmationCheckScope>
      )}
    </>
  )
}