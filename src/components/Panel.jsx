export default function Panel({ className = '', children, ...props }) {
  return <section {...props} className={`panel ${className}`.trim()}>{children}</section>
}
