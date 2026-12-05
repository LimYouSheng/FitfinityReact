import LoadingIndicator from './LoadingIndicator.jsx'
export default function PaginationControls({ currentPage, pageCount, pending = false, onPage }) {
  if (!pending && pageCount <= 1) return null

  return (
    <nav className="pagination-controls" aria-label="List pages">
      <button data-action-size="pagination"
        type="button"
        className="secondary-button"
        disabled={pending || currentPage === 1}
        onClick={() => onPage(currentPage - 1)}
      >
        Previous
      </button>
      <span>{pending ? <LoadingIndicator label="Loading page count…" /> : <>Page {currentPage} of {pageCount}</>}</span>
      <button data-action-size="pagination"
        type="button"
        className="secondary-button"
        disabled={pending || currentPage === pageCount}
        onClick={() => onPage(currentPage + 1)}
      >
        Next
      </button>
    </nav>
  )
}
