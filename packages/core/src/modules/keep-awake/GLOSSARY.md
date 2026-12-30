# Keep awake

Capability: keeps the computer awake while Verdikt works.

`KeepAwakeService` follows the preference `keepAwake`, off at first. While it is on, the computer does not sleep as long as a session works, a **Live script** or a **Tool call** runs, a **Notifier tool** waits for an answer, or a **Notification** is held until the user is **Away**. It hears each change and never polls, and it follows nothing while the preference is off. `KeepAwakePort` holds the computer: `DelegatedKeepAwakeAdapter` hands the call to the delegate the host passes to `CoreKeepAwakeModule.forRoot`, which the host's main process answers with one blocker, released when the host ends, and `FakeKeepAwakeAdapter` keeps the calls for the tests. Closing the lid or choosing Sleep still puts the computer to sleep, and a Linux desktop without a power service ignores it (ADR-0336).

## Language

**Kept awake**:
The computer does not go to sleep by itself, though its screen may turn off, until 30 seconds after the last work ends, so that two steps of a flow leave no gap.
_Avoid_: caffeinated, sleep blocked, insomnia
