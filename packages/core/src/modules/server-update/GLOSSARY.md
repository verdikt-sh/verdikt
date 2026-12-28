# Server update

How an owner or an admin learns that the server of an organisation is behind the newest stable release, what the update would break, and has it updated (ADR-0332). `ServerUpdateService` reads the version of each server and what it can do through `ServerService`, and the releases through `ReleaseService`. It keeps the update it follows, started from this device or seen on the server, in the `serverUpdates` preference, so that a restart of the app does not lose it.

## Language

**Server release offered**:
The newest stable release of Verdikt when it is above the version a server runs, whatever release channel the app follows.
_Avoid_: newer server, upgrade

**Outdated devices**:
The devices of the members whose app the offered release would no longer accept, counted only by an app at least as recent as that release, since an older app cannot know its floor.
_Avoid_: incompatible members, old clients

**Update phase**:
Where the update of a server stands as seen from this device: updating, migrating, done, failed, or late when it takes longer than it should. The app stops asking about a late one an hour after its start.
_Avoid_: step, stage
