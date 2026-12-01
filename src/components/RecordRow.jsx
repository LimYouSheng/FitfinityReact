/** Keep a record's View button keyboard-accessible while extending pointer activation to the row. */
export default function RecordRow({ as: Element = 'div', className = '', onOpen, children, ...attributes }) {
  return <Element {...attributes} className={`${className} selectable-record-row`.trim()} onClick={event => {
    if (event.defaultPrevented || event.target.closest('button, a, input, select, textarea, label, summary, [role="button"], [role="menuitem"], [contenteditable="true"]')) return
    onOpen()
  }}>{children}</Element>
}
