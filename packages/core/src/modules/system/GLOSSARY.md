# System

Capability: describes the host the page talks to.

`SystemService` answers `GetHostInfoQuery` with what the page shows about the host, records how long the host took to boot, and describes the **Machine** it runs on and the **System owner** it runs for.

## Language

**Host info**:
What the page shows about the host: its versions, its release channel, its platform and how long it took to be ready.
_Avoid_: host details

**Boot time**:
How long the host took from its start to the moment it could answer the page.
_Avoid_: startup time, launch time

**Release channel**:
The line of builds the running app belongs to: stable, beta, test, or dev for an unpackaged build.
_Avoid_: flavour, edition, track

**Machine**:
The kind of computer the host runs on: its chip, its number of cores, its memory and its operating system with its version. It is not the device, the install of the app that signs in to a server.
_Avoid_: hardware, specs

**System owner**:
The person whose account of the operating system the host runs under, known by its home folder, its user name and the name of its device.
_Avoid_: current user, OS user
