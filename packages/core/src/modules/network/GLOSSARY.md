# Network

Capability: tells whether the computer has a network.

`NetworkService` reads the addresses of the computer and sends nothing out, so a wait for the network costs nothing. It cannot tell a network that leads nowhere, such as a hotel's before its sign-in page: work that fails while **Online** still has to try again later.

## Language

**Online**:
The computer has an address another machine can reach, on any network, a private one included.
_Avoid_: connected, reachable
