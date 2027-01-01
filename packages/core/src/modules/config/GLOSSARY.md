# Config

Capability: gives the settings the host or the server was started with.

`CoreConfigService` reads and validates the environment once at boot; `config.config.ts` lists the keys each side reads, except the settings a module declares itself, such as those of the blob store (ADR-0281). It is also the one reader of the host platform, which no other file of the core reads (ADR-0152), and the one place of the **Data folder** (ADR-0351).

## Language

**Setting**:
One value the host or the server reads from its environment at boot, validated before anything else starts.
_Avoid_: option, flag, parameter

**Adapter mode**:
Whether the host runs its real adapters or the fake ones used by tests and demos.
_Avoid_: test mode, mock mode

**Host platform**:
The operating system the host runs on, `darwin` or `linux` as Node names them; the host refuses to start on any other, and a module picks what differs from a table with one entry per host platform (ADR-0152).
_Avoid_: OS, system, platform check

**Host start**:
Whether the host starts with the app, or is a restart of one that died while the app stayed open. What happens once per launch of Verdikt, such as turning off the tasks left on, skips a restart.
_Avoid_: boot, respawn, generation

**Data folder**:
The folder of this device where Verdikt keeps its database and its other files.
_Avoid_: app folder, user data, storage folder

**Data path**:
One file or folder of the **Data folder**, known by its name.
_Avoid_: store path, data file
