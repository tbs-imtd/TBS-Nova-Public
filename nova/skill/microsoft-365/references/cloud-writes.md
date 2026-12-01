# Cloud-write confirmation

Cloud access does not authorize a mutation. Before any write:

1. Read the current resource and concurrency token when available.
2. Show a preview containing the target, operation, exact content or field changes, and material
   side effects. Do not expose secrets or unnecessary field values.
3. Stop and wait for the user to confirm in a new turn.
4. Recheck the current resource and concurrency token. If it changed, show the conflict and request
   a fresh confirmation rather than overwriting it.
5. Execute the smallest authorized mutation and verify the returned resource or new version.

For deletion, the first confirmation authorizes preparation only. Then show the exact item to be
deleted, explain whether recovery is available, and wait for a second deletion-specific
confirmation turn before calling the delete tool.

A previous broad request such as "update everything" is not the required post-preview
confirmation. Do not place a confirmation flag in a tool call until the required user turn occurs.
