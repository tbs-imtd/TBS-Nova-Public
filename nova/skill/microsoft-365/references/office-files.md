# Office file round trips

Use the existing `docx`, `pptx`, or `xlsx` skill for the actual file inspection and edit. Use
`doc-coauthoring` when the request also requires iterative drafting or substantive document design.

## Classified mode

1. Open the classified source through the reviewed tool surface.
2. Choose the cloud write mode from the user's requested outcome:
   - When the user asks to update the existing file or retain the change through version history,
     edit a working copy and replace the same drive item after confirmation.
   - When the user asks to preserve the existing cloud item or create a separate deliverable,
     produce an explicitly named new file and upload it after confirmation.
3. Preview the exact filename, destination, write mode, and proposed changes.
4. Perform the selected upload only after confirmation in a new turn.

Treat "edit", "update", "change", and "add to" an existing cloud file as replacement requests
unless the user explicitly asks for a copy. Do not propose preserving the original as a separate
item merely because replacement requires more steps. A separately created item is a new copy, not
a new version of the source.

When the new file exists in Code Interpreter, invoke the server-managed classified upload tools
through programmatic tool calling. Start an opaque upload, read bounded chunks directly from disk,
encode each chunk with the runtime's standard single-line base64 encoder, upload at the exact
reported offset, and complete only after every byte is accepted. Never print base64, an upload URL,
or a copy-monitor URL to stdout or copy one into a direct tool call.

Programmatic Bash tool names replace hyphens with underscores. For the reviewed
`classified-m365` server, use `classified_file_list_mcp_classified_m365` or
`classified_file_search_mcp_classified_m365` to resolve the drive, then invoke
`classified_start_drive_upload_mcp_classified_m365`,
`classified_upload_drive_chunk_mcp_classified_m365`, and
`classified_complete_drive_upload_mcp_classified_m365` in the same programmatic call. Use
`classified_file_create_mcp_classified_m365` only for the bounded legacy path when it remains
enabled by the administrator.

If a chunk, status, or completion call fails, cancel that exact upload ID immediately in the same
programmatic call. Do not start a second replacement while the first checkout is unresolved. If
the upload session is no longer available but version history still shows its unpublished
checkout, report the exact eTag and checkout version and request explicit confirmation before
calling `classified-file-discard-checkout`. That recovery permanently discards unpublished
checkout content and must never be used for an unidentified or user-created checkout.

If the user requested a destination folder that does not exist, do not ask them to create it
manually when `classified-folder-create` is available. Create the exact folder name with conflict
behavior `fail`, verify the returned folder ID and existing web URL, then upload into that folder.
For Protected B, the selected parent must be beneath an administrator-certified Protected B root.
The tool confirms that the folder is inside that certified container; it does not claim that the
folder itself carries a verified file sensitivity label. For programmatic calling, the normalized
function name is `classified_folder_create_mcp_classified_m365`.

Folder rename, move, and copy follow the same rule: require the current eTag, verify both source and
destination certified ancestry, and report container certification without claiming a folder
sensitivity label. Cross-drive moves copy and verify first, then delete the unchanged source.

For an approved replacement, retrieve and re-check the current eTag, use mode `replace`, and let the
classified upload workflow verify the new version and label. Supply a concise `versionComment`
that begins with `Nova:` and summarizes the confirmed change. The server checks out the Office
file, checks it in with that Microsoft 365 version-history comment, and returns the verified
previous and new version IDs. Report those IDs and the returned check-in comment. A failed
post-write verification must restore the prior version. Word and PowerPoint edits use approved
code execution to edit OOXML before this safe replacement. Excel edits use the classified
persistent workbook-session tools and close with post-edit ancestry and label verification.

After replacement, call `classified-file-list-versions` for the same drive and item. Verify that
the returned newest version ID matches the completion result, then report its timestamp, size, and
modifying identity. Treat this Microsoft 365 version record as the authoritative change trail.
Do not describe a version-history check-in comment as a native Word or PowerPoint review comment;
Microsoft Graph does not expose native PowerPoint comment creation through this workflow.

Never claim that an existing item was updated or that version history was created unless the
completion result identifies the same drive item and returns both `previousVersionId` and
`newVersionId`. For a new copy, report it explicitly as a separate file and include the returned
item ID and web URL.

## Generic mode

1. Retrieve the current drive item, eTag, and version history when the selected tools expose them.
2. Edit the retrieved artifact with the matching Office skill.
3. Before upload, retrieve the item again. If its eTag changed, stop, explain the concurrent change,
   refresh the source, and request a new confirmation.
4. After confirmation, update the same drive item and verify that a new version exists.
5. If version history cannot be established or the service is not configured to create versions,
   preserve the source and save an explicitly named new copy instead.

Never infer that OneDrive or SharePoint versioning is enabled merely because an item has an eTag.
