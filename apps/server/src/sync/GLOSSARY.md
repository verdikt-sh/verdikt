# Server sync

How the organisation's server receives the writes of each device and hands them to the others: it applies each **Mutation** once per **Client**, numbers every row it keeps as a **Change**, and sends a **Poke** to the signed-in apps when changes arrive. `PushMutationsCommandHandler` applies a batch of mutations for the organisation `AccountsService` names (ADR-0094); `PullChangesQueryHandler` answers the changes after a cursor; `PokeGateway` keeps a WebSocket per signed-in app and pokes it when the change feed says the organisation moved (ADR-0093). A `document.save` of a live row is refused while the server does not hold its content (ADR-0100), and one on a task another member owns is refused (ADR-0128).
`DirectoryChangedEventHandler` moves the **Directory number** and pokes the organisation when a member renames themself (ADR-0134).

## Language

**Mutation**:
One write of a task, a comment thread, a comment or a document row, as the organisation's server receives it.
_Avoid_: operation, command, write

**Client**:
The id a device speaks to this server as, under which its mutations are numbered.
_Avoid_: device, session, installation

**Change**:
A row of a synced table as this server last wrote it, ordered by the organisation's sequence, which a pull hands out after a cursor.
_Avoid_: diff, delta, record

**Poke**:
A message with no data that tells a signed-in app the organisation has new changes to pull.
_Avoid_: push, notification, ping

**Directory number**:
A number that moves each time a member renames themself, so an app knows to read the member directory again.
_Avoid_: directory version, rename counter
