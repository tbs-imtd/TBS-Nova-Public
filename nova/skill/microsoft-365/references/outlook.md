# Outlook mail and calendar

## Classified mode

- Mail is limited to search, open, attachment access, and draft creation. Never send mail.
- Calendar access is read-only, available only in an Unclassified chat, and limited to events whose
  Outlook sensitivity is `normal`.
- Treat a classified denial as final. Explain the denial without retrying through generic tools.

## Generic mode

- Use only the mail and calendar reads exposed by the selected tools.
- Before creating or changing a draft, event, attendee list, or response, follow
  [cloud-writes.md](cloud-writes.md).
- Do not send mail unless a selected tool supports sending and the user explicitly confirms the
  final recipients, subject, and body in a new turn.

For calendar results, preserve the returned timezone, cancellation, all-day, location, conflict,
and link information. Calendar navigation in Nova filters the events already returned; it does not
authorize or imply additional date-range requests.
