# OneDrive, SharePoint, and Lists

## Classified mode

- Use only the registered `classified-*` tools and exact policy-authorized resources.
- SharePoint List item access is Unclassified-only and limited to exact operator-certified
  `{siteId, listId}` pairs. The container rule is not a Purview label on each item.
- List tools may read configured lists, columns, and bounded items and may create, update, or delete
  items. Person, lookup, taxonomy, calculated, attachment, and multi-valued writes are unsupported.
- List or column creation, schema administration, and permission changes are unavailable.
- Preserve policy denials. Never switch to generic SharePoint tools to bypass them.

## Generic mode

- Prefer stable site, drive, list, and item identifiers returned by the selected tools.
- Use bounded reads and retrieve only fields needed for the task.
- Do not create sharing links or change permissions unless the user asked for that exact action and
  confirms the proposed audience and access level in a new turn.
- Apply [cloud-writes.md](cloud-writes.md) to List item and file mutations.
