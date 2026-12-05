# Organisation plugin

Capability: keeps on this device a copy of the plugin repository the organisation's server publishes.

`OrganisationPluginService` reads the organisation plugin repository, a term of the [accounts glossary](../../../../../apps/server/src/accounts/GLOSSARY.md), from the session `ServerService` keeps, and keeps a **Plugin clone** of it under the app's data folder. It clones or fetches that repository in the background, following the server's current origin, and answers from the disk alone, so starting a session or listing skills never waits on the network; when and how often it fetches is in ADR-0156. `OrganisationPluginPort` has a git adapter, which runs git through the process module, and an in-memory fake.

## Language

**Organisation plugin**:
The skills and flows an organisation shares with its members, kept in one GitHub repository laid out as a Claude Code plugin.
_Avoid_: org plugin, skill pack, marketplace

**Plugin clone**:
The copy of the organisation plugin this device keeps, the only one the app reads and the one every start of Claude Code loads; the app never writes into it, since its skills and flows are changed by a pull request on the repository.
_Avoid_: checkout, cache, mirror

**Namespace**:
The prefix that Claude Code puts before every skill of the organisation plugin, and that Verdikt puts before every organisation flow: the name the plugin gives itself, or the repository's name when it gives none.
_Avoid_: prefix, plugin name, scope
