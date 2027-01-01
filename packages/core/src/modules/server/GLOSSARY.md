# Server

The organisation's server, as this device sees it: the session that connects the app to it, and whether the app and the server can still work together. `ServerService` connects and disconnects the app, keeps the session in the secret store through `SessionSecretService`, which reads it and writes it one change at a time, and learns the link at each call; `AccessLinkService` holds the access link the page opened and exchanges it for a session; `MemberService` lists, removes and resets the members, and issues and revokes their access links; `MemberDirectoryService` keeps the **Member directory** of the organisation, which `ServerService.memberNames()`, `members()` and `learnMembers()` serve to the other modules; `SessionAdoptionService` adopts each new session, reading the Holders of its organisation from the session it had and from the `HolderSource` the `sync` module registers through `ServerService.answerHoldersWith` (ADR-0230); `GetServerQuery`, `ListDevicesQuery`, `ConnectServerCommand`, `CheckServerCommand`, `SignOutDeviceCommand`, `GetAccessLinkQuery`, `OpenAccessLinkCommand`, `AcceptAccessLinkCommand`, `RenameAccountCommand`, `DismissAccessLinkCommand`, `ListMembersQuery`, `RemoveMemberCommand`, `ResetMemberPasswordCommand`, `CreateInvitationLinkCommand`, `CreateResetLinkCommand` and `RevokeAccessLinkCommand` serve the page; `CompatibilityDomainService` compares the two sides' floors, `HolderDomainService` refuses a session of a member who is not the **Holder** of its organisation and names that Holder for the refusal, `ServerAnswerDomainService` turns a refused or unreachable answer into the value or the exception each call names for it, and `ServerApiPort` is how the app calls the server. What another module sends or reads is a part of that port, one per feature (`documents`, `frictions`, `conversationUploads`, `costs`…), so a new call widens the part of its feature and no other; what stays on the port itself is this module's own work, the sessions, the members and their links, and the sync. `ServerService.putDocument`, `listDocuments` and `readDocument` carry the content of documents for the `sync` module, under the same session (ADR-0100). `ServerFeaturesService` keeps the features a compatible server named when the app connected to it, then at each check, forgotten with the session, which `ServerService.offers` reads, and tells through `ServerService.offersAt` what the server that last answered at an address names before the app joins it, so the join screen says when the server copies conversations (ADR-0112); as they live in memory only, the app sends a server no conversation after a restart until a compatible one answers; `ServerService.callConversationUploads` hands the `conversation-upload` module the `conversationUploads` part of the port under the same session, to send a chunk of a conversation copy or to have the server delete the copies the member holds of one task, which the module can still give up right before the request leaves (ADR-0267), `ServerService.conversationCopies` lists the copies the member sent of some sessions and `ServerService.readConversationChunk` reads one chunk of one, through `ConversationCopiesService`, the one place that checks the server names the `conversation-reading` feature (ADR-0289), and `ServerService.callFrictions` hands the `friction` module the `frictions` part, for a batch of at most 100 frictions, which it sends only while the server named the `frictions` feature (ADR-0182). `ServerService` publishes `ServerStateChangedEvent` when the session or the link changes, and when it reads an **Unreadable session** at last, and `ServerCheckedEvent` after each check of the server. `MemberDirectoryChangedEvent` announces that a refresh of the **Member directory** changed who is listed or how they are named. `ServerService.pullChanges` hands the **Directory number** of each pull to `MemberDirectoryService.follow`, which reads the directory again when it moved. `DeviceNamePort` reads the name macOS shows for this device, or its host name elsewhere. `AccountNamePort` reads the full name of the account on macOS, and its user name elsewhere, which `GetAccessLinkQuery` serves as the name Join suggests (ADR-0134).

## Language

**Server**:
The organisation's self-hosted Verdikt server, which the app connects to by its address.
_Avoid_: backend, cloud, instance

**Organisation signed out of**:
An organisation whose session on this device ended without the user leaving it (ADR-0357).
_Avoid_: former organisation, disconnected organisation

**Server address**:
The https origin the user types to reach the server, with http accepted on this device only.
_Avoid_: server URL, endpoint

**Session**:
The sign-in of one account on this device, which the server granted as a token. The host keeps it in `secrets.json`, encrypted by the keychain, until it ends.
_Avoid_: login, auth state

**Unreadable session**:
A session this device still keeps but the keychain could not read this time, an **Unreadable secret**; the device stays signed in until a **Disconnect** (ADR-0172). One can stay unreadable beside another organisation that is signed in: `ServerService.hasUnreadableSession` tells it, so nothing takes the organisation for left.
_Avoid_: lost session, locked session

**Disconnect**:
Ending, at the user's request, this device's session with one organisation, while the other organisations stay connected (ADR-0183).
_Avoid_: log out, sign out

**Connection**:
What the page shows of the session of one organisation: the organisation, the server, the account, and whether conversations are copied to that server (ADR-0112) and whether it can delete those copies (ADR-0267), each when known. The app keeps one per organisation (ADR-0183).
_Avoid_: membership, server status

**Organisation**:
The team that owns the server, whose name the app shows once connected.
_Avoid_: company, workspace, tenant

**Current organisation**:
The space the screen shows, one connected **Organisation** or **Personal**, to which a new task belongs: the organisation the user chose while it is connected, **Personal** otherwise. `ServerService.shownOrganisation()` is the one place that answers it, and connecting to an organisation makes it the current one (ADR-0183).
_Avoid_: active organisation, selected workspace

**Personal**:
The space of the tasks that belong to no **Organisation** this device is attached to, always there whether connected or not: they stay on this device and never go up to a server. Unlike a **Personal flow** or a **Personal skill**, which say where a file comes from, it names which space a task is in.
_Avoid_: solo, local org

**Account**:
The email and role the session signed in with, and the name the member chose, which only they change.
_Avoid_: user, profile

**Role**:
What the account may do in the organisation: owner, admin or member.
_Avoid_: permission, rank

**Member**:
A person of the organisation that an owner or an admin sees in Settings, with their role and how many devices they are signed in on.
_Avoid_: teammate, seat, colleague

**Member directory**:
The id and name of every member of the organisation, as this device last learned them from the server, and the email of each member who signed in on this device. A member the server no longer lists stays in it, so their comments still show their name.
_Avoid_: colleague list, roster, address book

**Holder**:
A member whose work this device holds in an organisation, until the organisation is removed from the device: the member of its live session and the member each of its rows was written as. A device holds the work of one member per organisation, but rows written before that rule may name more than one Holder, and a member is refused only when none of them is that member (ADR-0230).
_Avoid_: current member, row owner

**Directory number**:
A number that moves each time a member renames themself, so this device knows to read the **Member directory** again.
_Avoid_: directory version, rename counter

**Access link**:
A link the server issues once, as an invitation, a first admin's link or a reset, that lets one person set or replace their password and opens a session.
_Avoid_: invite link, magic link, join link

**Document link**:
A link that points at one document of one task on one organisation's server.
_Avoid_: share link, permalink

**Link**:
Whether the server answered the last call this launch: unchecked, reachable or unreachable.
_Avoid_: connection status, connectivity, online

**Reach**:
The time during which the server answers without a break, from the moment the **Link** becomes reachable until it no longer is, or until the computer wakes from sleep, which starts a new one. Each has a number, so what was read in one is known to be old in the next.
_Avoid_: online period, uptime

**Check**:
The call to the server that learns whether the versions go together, the link, and whether the session still holds.
_Avoid_: ping, heartbeat, poll

**Device**:
One install of the desktop app, solo or signed in to the account; once signed in, each has its own session.
_Avoid_: machine, client, computer

**Device name**:
The name this device goes by on its system, which the server shows beside the session. The server may know no name for a device, which the app then shows as "Unnamed device".
_Avoid_: hostname, machine name

**Protocol**:
The number each side announces for the shape of what crosses between the app and the server.
_Avoid_: API version, schema version

**Floor**:
The lowest protocol of the other side that one side still works with, with the release that brings it.
_Avoid_: minimum version, baseline

**Incompatibility**:
The verdict, from the server's last readable compatibility answer, that one side's protocol is under the other's floor, naming which side is too old and the release it needs.
_Avoid_: version mismatch, version conflict

**Sharing pause**:
The state of the app while an incompatibility holds, in which only the work that needs the server stops and local work goes on.
_Avoid_: lock, block, read-only mode
