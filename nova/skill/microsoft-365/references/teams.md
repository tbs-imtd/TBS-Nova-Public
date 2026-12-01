# Microsoft Teams

Use only tools from the dedicated `protected-b-teams` server selected for the current Protected B
conversation. Teams access is unavailable in Unclassified conversations. If the dedicated server
is not selected, say that Teams access is unavailable; do not substitute Outlook groups,
SharePoint sites, another Microsoft 365 server, or inferred membership.

## Read workflows

- Discover the signed-in user's teams with `list-joined-teams`, then discover channels with
  `list-team-channels` before requesting messages.
- Read chats with `list-chats` and `list-chat-messages`.
- Read channel conversations with `list-channel-messages` and
  `list-channel-message-replies`.
- Treat `403` as an authorization or membership denial and `404` as unavailable; do not reveal
  whether an inaccessible team, channel, chat, or message exists.

## Write workflows

Read [cloud-writes.md](cloud-writes.md) before sending, replying, reacting, or creating a chat or
channel. The preview must identify the exact team and channel or chat, the operation, and the exact
message or reaction. Use the chat send operation for chats and the channel send operation for channels.

Ordinary chat or channel creation is optional and must be unavailable unless the corresponding
tool is selected. Never create, delete, archive, or unarchive a team; change team membership or
ownership; change organization-wide settings; or administer applications through Nova.

Teams tools are authorized only in Protected B conversations through `protected-b-teams`. Never
retry a classified denial with `m365`, `classified-m365`, another generic Graph server, or an
Unclassified conversation.
