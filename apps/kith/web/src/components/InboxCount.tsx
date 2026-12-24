/** How many things wait in the Inbox, on its link in the header, so it shows from any page. */
export function InboxCount({ waiting }: { waiting: number }) {
  return waiting > 0 ? (
    <span className="dash-count num">
      <span aria-hidden="true">{waiting}</span>
      <span className="visually-hidden">{waiting} waiting</span>
    </span>
  ) : null
}
