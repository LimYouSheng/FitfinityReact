import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { inboxQuery, inboxPageKey } from '../../services/apiPortalInbox.js'
import usePendingResource from '../../hooks/usePendingResource.js'
import { PortalData } from '../../hooks/usePortalData.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { messageVisibleTo } from '../../app/messageInbox.js'
import AdminApprovalInbox from './AdminApprovalInbox.jsx'
import { canViewRemuneration } from '../../app/permissions.js'
import { managesOperations } from '../../app/permissions.js'
import usePageState from '../../hooks/usePageState.js'
import RequestStatusBadge from './RequestStatusBadge.jsx'
import RequestReview from './RequestReview.jsx'
import RenewalDismissal from './RenewalDismissal.jsx'
import { canDismissRenewal } from '../../app/renewals.js'
import MessageUndo from './MessageUndo.jsx'
import { requestTypes } from '../../app/requestTypes.js'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import StatusBadge from '../../components/StatusBadge.jsx'
import Panel from '../../components/Panel.jsx'
import useSwipeBack from '../../hooks/useSwipeBack.js'
import ModalPortal from '../../components/ModalPortal.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import DateFilterField from '../../components/DateFilterField.jsx'
import SelectField from '../../components/SelectField.jsx'
import usePagination from '../../hooks/usePagination.js'
import { filterMessages, messageCategory, MESSAGE_CATEGORIES } from './messageFilters.js'
import { orderMessages } from './messageOrdering.js'
import { relatedMessageLinks } from './messageLinks.js'
import { formatTimestamp } from '../../utils/date.js'

export default function MessagesPage({ category, onCategoryChange, sharedUnread = false, ...props }) {
  const pending = usePendingResource('inbox')
  const [localCategory, setLocalCategory] = useState('all')
  const [pageCount, setPageCount] = useState(null)
  const { readPage, revision } = props
  const onUnreadCount = useCallback(count => setPageCount({ readPage, revision, count }), [readPage, revision])
  const unread = sharedUnread ? props.unreadCount : (pageCount?.readPage === readPage && pageCount?.revision === revision ? pageCount?.count : undefined) ?? props.unreadCount ?? props.messages.filter(message => messageVisibleTo(props.user, message) && !message.read).length
  return <>
    <div className="page-head">
      <div><span className="eyebrow">Updates</span><div className="heading-with-status"><h1>Messages</h1>{(sharedUnread ? unread === undefined : pending) ? <LoadingIndicator label="Loading unread count…" /> : <StatusBadge tone="blue">{unread} new</StatusBadge>}</div></div>
    </div>
    <MessageInbox {...props} onUnreadCount={onUnreadCount} category={category ?? localCategory} onCategoryChange={onCategoryChange ?? setLocalCategory} />
    {(category ?? localCategory) === 'approvals' && props.adminApprovalServices && managesOperations(props.user) && <AdminApprovalInbox services={props.adminApprovalServices} user={props.user} />}
  </>
}

export function MessageInbox({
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
  const markingUnread = useRef(false)
  const [unreadBusy, setUnreadBusy] = useState(false)
  const [messageError, setMessageError] = useState('')
  const [query, setQuery] = usePageState('MessagesPage.query', '')
  const [fromDate, setFromDate] = usePageState('MessagesPage.fromDate', '')
  const [toDate, setToDate] = usePageState('MessagesPage.toDate', '')
  const direct = useResourcePage({ subject: selectedId }, `message/${selectedId ?? ''}`, selectedId ? readPage : undefined, revision, inboxQuery, inboxPageKey)
  const resetKey = `${user.id}|${category}|${query}|${fromDate}|${toDate}`
  const remote = useResourcePage({ category, query, start: fromDate, end: toDate }, resetKey, embedded ? undefined : readPage, revision, inboxQuery, inboxPageKey, 120000)
  const messages = remote ? remote.items : initialMessages
  const pending = remote ? remote.pending : legacyPending
  useEffect(() => { if (remote?.error?.resourceDenied) onUnreadCount?.(undefined); else if (remote?.unread !== undefined) onUnreadCount?.(remote.unread) }, [remote?.unread, remote?.error?.resourceDenied, onUnreadCount])

  const userMessages = useMemo(
    () => orderMessages(messages.filter(message => messageVisibleTo(user, message)).map(message => renewalStates[message.id] ? { ...message, renewalStatus: renewalStates[message.id] } : message)),
    [messages, user, renewalStates],
  )
  const visible = useMemo(
    () => filterMessages(userMessages, { query, from: fromDate, to: toDate, category, timeZone }),
    [category, fromDate, query, toDate, userMessages, timeZone],
  )

  const selectedDetail = useMemo(() => direct ? { value: direct.items[0], error: direct.error } : null, [direct])
  // Marking read can move this row off-page before its direct read finishes.
  // Keep the opened control mounted, but never retain it across an access denial.
  const opened = openedMessage?.scope === scope && openedMessage.message.id === selectedId && (user.role !== 'trainer' || openedMessage.revision === revision) ? openedMessage.message : null
  const selected = useMemo(() => readPage && selectedId ? selectedDetail?.value ?? (selectedDetail?.error?.resourceDenied ? null : userMessages.find(message => message.id === selectedId) ?? opened) ?? { id: selectedId, loading: !selectedDetail?.error, unavailable: Boolean(selectedDetail?.error), title: 'Message unavailable', body: '' } : userMessages.find(message => message.id === selectedId) ?? null, [readPage, selectedId, selectedDetail, userMessages, opened])
  const relatedLinks = useMemo(
    () => relatedMessageLinks(selected, { user, clients, trainers, sessions, exercises, packages, contentEntries }),
    [clients, contentEntries, exercises, packages, selected, sessions, trainers, user],
  )
  const pagination = usePagination(visible, resetKey, 'pagination', remote)
  const [selection, setSelection] = useState({ scope: '', ids: [] })
  const [bulkBusy, setBulkBusy] = useState(false)
  const bulkPending = useRef(false)
  const selectionScope = `${user.id}|${category}|${query}|${fromDate}|${toDate}|${pagination.currentPage}`
  const checkedIds = selection.scope === selectionScope ? selection.ids : []
  const pageIds = pagination.items.map(message => message.id)
  const toggleSelection = (id, checked) => setSelection({ scope: selectionScope,
    ids: checked ? [...new Set([...checkedIds, id])] : checkedIds.filter(value => value !== id) })
  const markSelected = async read => {
    if (bulkPending.current || receipts.current.size) return
    const targets = pagination.items.filter(message => checkedIds.includes(message.id) && message.read !== read)
    bulkPending.current = true
    setBulkBusy(true)
    setMessageError('')
    let completed = 0
    try {
      for (const message of targets) {
        await (read ? onMarkRead : onMarkUnread)(message.id, ...(readPage ? [message] : []))
        completed += 1
        if (!mounted.current) return
        setSelection(value => ({ ...value, ids: value.ids.filter(id => id !== message.id) }))
      }
      setSelection({ scope: selectionScope, ids: [] })
    } catch (error) {
      if (mounted.current) setMessageError(`${completed} of ${targets.length} messages updated. ${error.message}`)
    } finally {
      bulkPending.current = false
      if (mounted.current) setBulkBusy(false)
    }
  }


  useEffect(() => {
    mounted.current = true
    const syncOverlay = () => {
      closingMessage.current = false
      if (history.state?.fitfinityOverlay === 'message') {
        setSelectedId(history.state.messageId ?? null)
      } else {
        setSelectedId(null)
      }
    }

    window.addEventListener('popstate', syncOverlay)
    return () => { mounted.current = false; window.removeEventListener('popstate', syncOverlay) }
  }, [])

  const openMessage = message => {
    if (history.state?.fitfinityOverlay === 'message' || bulkPending.current) return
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
    if (message.read) return

    // Present cached content now. Serialize receipt writes, including rapid close/reopen.
    const pending = receipts.current
    let receipt = pending.get(message.id)
    if (!receipt) {
      const previous = [...pending.values()].at(-1)
      const mark = async () => {
        if (previous) await previous.catch(() => {})
        if (mounted.current) await onMarkRead(message.id, ...(readPage ? [message] : []))
      }
      receipt = mark().finally(() => {
        pending.delete(message.id)
        if (mounted.current) setReading([...pending.keys()])
      })
      pending.set(message.id, receipt)
      setReading([...pending.keys()])
    }
    receipt.catch(error => {
      if (mounted.current && history.state?.fitfinityOverlayId === overlayId) {
        setMessageError(error.message || 'Could not mark the message as read.')
      }
    })
  }

  const closeMessage = useCallback(() => {
    if (history.state?.fitfinityOverlay === 'message') {
      if (closingMessage.current) return
      closingMessage.current = true
      history.back()
    } else {
      setSelectedId(null)
    }
  }, [])

  const dismissRenewal = async (id, reviewed) => {
    const result = await onDismissRenewal(id, ...(readPage ? [reviewed] : []))
    if (!mounted.current) return
    setRenewalStates(current => ({ ...current, [id]: result?.renewalStatus ?? 'removed' }))
    if (history.state?.fitfinityOverlay === 'message' && history.state.messageId === id) {
      setSelectedId(null); closeMessage()
    }
  }
  const removeAction = message => onDismissRenewal && canDismissRenewal(user, message, clients.find(client => client.id === message.clientId))
    ? <RenewalDismissal key={`${user.id}:${message.id}`} message={message} disabled={Boolean(readPage && (direct?.pending || !message.renewalClientVersion))} onDismiss={id => dismissRenewal(id, message)} /> : null

  const markSelectedUnread = async () => {
    if (!selected || markingUnread.current) return
    const messageId = selected.id
    markingUnread.current = true
    setUnreadBusy(true)
    setMessageError('')
    try {
      await onMarkUnread(messageId, ...(readPage ? [selected] : []))
      setSelectedId(current => current === messageId ? null : current)
      if (history.state?.fitfinityOverlay === 'message' && history.state.messageId === messageId) history.back()
    } catch (error) {
      setMessageError(error.message || 'Could not mark the message unread. Try again.')
    } finally {
      markingUnread.current = false
      setUnreadBusy(false)
    }
  }

  const openRelated = link => {
    setSelectedId(null)
    onOpenRelated(link)
  }

  useSwipeBack({
    enabled: Boolean(selected),
    onBack: closeMessage,
    routeKey: `${user.id}/${selectedId ?? ''}`,
    surface: '.message-detail-modal',
  })

  return (
    <>
      <Panel className={embedded ? 'dashboard-renewals' : ''}>
        {embedded ? <div className="section-head renewal-heading">
          <div className="renewal-total" role="status" aria-label="Total renewal follow-ups" aria-atomic="true">
            <strong className="renewal-count">{pending ? <LoadingIndicator label="Loading renewal count…" /> : totalCount ?? visible.length}</strong>
            <div><h2>Renewals</h2><span>Total follow-ups</span></div>
          </div>
          <button data-action-size="message" type="button" className="secondary-button small" onClick={onViewAll} aria-label="View All Renewals">All Renewals</button>
        </div> : <div role="group" aria-label="Message categories">
          <SelectField aria-label="Message category" value={category} onChange={event => onCategoryChange(event.target.value)}>
            {MESSAGE_CATEGORIES.filter(item => item.key !== 'remuneration' || canViewRemuneration(user)).map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
          </SelectField>
        </div>}
        {!selected && messageError && <FailureFeedback error={messageError} />}
        {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
        {!embedded && <div className="message-search-controls" aria-label="Message filters">
          <label>
            <span className="filter-label">Search</span>
            <input autoComplete="off"
              aria-label="Search messages"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search message content"
            />
          </label>

          <DateFilterField
            label="From"
            hint="Select start date"
            ariaLabel="Messages from date"
            value={fromDate}
            max={toDate}
            onChange={setFromDate}
          />

          <DateFilterField
            label="To"
            hint="Select end date"
            ariaLabel="Messages to date"
            value={toDate}
            min={fromDate}
            onChange={setToDate}
          />
        </div>}

        {!embedded && <div className="message-bulk-actions" aria-label="Selected message actions">
          <div className="message-page-selection">
            <input autoComplete="off" type="checkbox" aria-label="Select all messages on this page" disabled={bulkBusy || !pageIds.length} checked={pageIds.length > 0 && pageIds.every(id => checkedIds.includes(id))} onChange={event => setSelection({ scope: selectionScope, ids: event.target.checked ? pageIds : [] })} />
            <span aria-live="polite">{checkedIds.length} selected</span>
          </div>
          <div className="message-selection-buttons">
            <button data-action-size="message" type="button" className="secondary-button small" disabled={bulkBusy || reading.length > 0 || !checkedIds.length} onClick={() => markSelected(true)} aria-label="Mark selected as read">Mark Read</button>
            <button data-action-size="message" type="button" className="secondary-button small" disabled={bulkBusy || reading.length > 0 || !checkedIds.length} onClick={() => markSelected(false)} aria-label="Mark selected as unread">Mark Unread</button>
          </div>
        </div>}

        <div className="message-title-list" aria-label={embedded ? 'Renewal messages' : 'Message list'}>
          {!embedded && <div className="message-title-head message-title-grid">
            <span aria-hidden="true" />
            <span>Message</span>
            <span>Date &amp; time</span>
            <span>Status</span>
          </div>}

          {pending && !visible.length && <article aria-busy="true" className={`message-title-row message-title-grid ${embedded ? 'message-title-preview' : ''}`}>
            {!embedded && <input type="checkbox" disabled aria-label="Select message" />}
            <div className="message-title-content"><button type="button" className="message-title-button" disabled aria-label="Loading message"><strong><LoadingIndicator label="Loading message…" /></strong></button></div>
            {!embedded && <span className="message-title-time"><LoadingIndicator label="Loading message date and time…" /></span>}
            {!embedded && <span className="message-approval-status"><StatusBadge><LoadingIndicator label="Loading message status…" /></StatusBadge></span>}
          </article>}
          {(embedded ? visible.slice(0, 3) : pagination.items).map(message => (
            <article
              key={message.id}
              className={`message-title-row message-title-grid ${embedded ? 'message-title-preview ' : ''}${message.read ? 'read' : 'unread'}`}
              onClick={() => openMessage(message)}
            >
              {!embedded && <input autoComplete="off" type="checkbox" aria-label={`Select ${message.title}`} disabled={bulkBusy} checked={checkedIds.includes(message.id)} onClick={event => event.stopPropagation()} onChange={event => toggleSelection(message.id, event.target.checked)} />}
              <div className="message-title-content">
              <button
                type="button"
                className="message-title-button"
                aria-label={`Open ${message.title}`}
                title={embedded ? message.title : undefined}
              >
                <strong>{message.title}</strong>
              </button>
              </div>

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

          {!pending && !visible.length && (
            <div className="empty">
              {embedded ? 'No renewal messages.' : query || fromDate || toDate || category !== 'all' ? 'No messages match these filters.' : 'No messages.'}
            </div>
          )}
        </div>

        {!embedded && <PaginationControls {...pagination} onPage={pagination.setPage} />}
      </Panel>

      {selected && (
        <ModalPortal>
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={closeMessage}
          >
            <section
              className="modal-card message-detail-modal"
              role="dialog"
              onClick={event => event.stopPropagation()}
              aria-modal="true"
              aria-label={selected.loading ? 'Message' : selected.title}
            >
              <div className="modal-head">
                <h2>{selected.loading ? <LoadingIndicator label="Loading message title…" /> : selected.title}</h2>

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

                  <RequestStatusBadge message={selected} />
                </div>

                {selectedDetail?.error && <FailureFeedback error={selectedDetail.error} onRecover={direct?.retry} reading retained />}
                {selected.loading ? <LoadingIndicator label="Loading message content…" /> :
                  selected.body && !(selected.request && ['Please review this change.', 'The booking stays unchanged until approval.'].includes(selected.body)) && <p>{selected.body}</p>}
                {selected.cancelledAt && selected.cancelledBy && <p>
                  Cancelled by {selected.cancelledBy.name} · <time dateTime={selected.cancelledAt}>{formatTimestamp(selected.cancelledAt, timeZone)}</time>
                </p>}
                {requestTypes.includes(selected.request?.type) && (managesOperations(user) || selected.request.trainerId === user.trainerId) && (
                  <RequestReview key={selected.id} message={selected} trainers={trainers} sessions={sessions}
                    onResolve={managesOperations(user) && onResolveRequest ? (id, decision, version) => onResolveRequest(id, decision, version, ...(readPage ? [selected] : [])) : undefined}
                    onCancel={onCancelRequest && user.role === 'trainer' && selected.request.trainerId === user.trainerId ? id => onCancelRequest(id, ...(readPage ? [selected] : [])) : undefined} />
                )}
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
                {selected.undo && <MessageUndo key={`${user.id}:${selected.undo.id}`} message={selected} timeZone={timeZone} onUndo={onUndo} />}
              </div>
              <div className="modal-actions message-popup-actions">
                {messageError && <FailureFeedback error={messageError} />}
                <div className="message-popup-buttons">
                  {removeAction(selected)}
                  {selected.renewalStatus && selected.renewalStatus !== 'active' && <StatusBadge className="renewal-closed-status">{selected.renewalStatus === 'renewed' ? 'Renewed' : 'Removed from renewals'}</StatusBadge>}
                  <button data-action-size="message" type="button" className="secondary-button" disabled={unreadBusy || reading.includes(selected.id) || selected.loading || selected.unavailable} onClick={markSelectedUnread}>
                    {unreadBusy ? <BusyLabel>Marking</BusyLabel> : 'Mark as Unread'}
                  </button>
                </div>
              </div>
            </section>
          </div>
        </ModalPortal>
      )}
    </>
  )
}
