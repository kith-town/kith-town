/**
 * Subscribe to this one game, as one calendar icon. `webcal:` hands the feed to
 * the calendar app; for Google, copy the link address and paste it in.
 */
export function CalendarLink({ url }: { url: string }) {
  return (
    <a
      className="btn calendar"
      href={url.replace(/^https?:/, 'webcal:')}
      title="Subscribe in your calendar"
    >
      <span className="visually-hidden">Subscribe in your calendar</span>
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
      </svg>
    </a>
  )
}
