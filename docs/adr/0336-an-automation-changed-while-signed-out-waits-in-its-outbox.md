---
status: accepted
---

# 0336 — An automation changed while signed out waits in its outbox

An automation changed while its member was signed out could be lost at the next sign-in. Its outbox was closed, as those of the tasks, comments and documents are, and the change was to be found again from its date in the last phase of the first upload. The pull runs well before that phase, and only a row that waits in the outbox is safe from it ([ADR-0293](0293-an-automation-has-a-private-copy-on-its-organisation-s-server-and-runs-on-one-computer.md)): it wrote the server's older copy over the change, on this device and then for good. This changes how the automations use the contract of [ADR-0118](0118-every-upload-phase-sends-through-one-outbox-contract.md), "One contract, `SyncOutbox`, in `libs/sync`"; ADR-0293 stays as it is.

**The automation outbox keeps queueing until a Leave**, as the labels do ([ADR-0319](0319-a-device-sends-the-label-keys-that-changed-and-its-waiting-change-wins-over-a-pull.md)). A change is queued in the transaction that writes it, so no quit, clock or phase decides whether it is sent, and the rule of ADR-0293 for a row that waits covers it. Its member's next session sends it, and no other member's.

**It uploads nothing from its rows.** The first time an organisation is attached, opening the outbox queues what the member already has there, in one transaction. Afterwards only what was changed here is queued, so an automation received from another device is not sent back, even when the clock of that device is ahead; a **Resend** (ADR-0324) and the migration below are the exceptions. The phase stays in the list of upload phases, which saved uploads name, and has nothing to send.

**A migration queues once what an older app left out**: what changed since each signed-out organisation was detached, and what an upload cut short had not sent yet, everything when the state of that upload cannot be read. It leaves out what was surely only received: an automation another device runs, last changed before this device checked it and never started here. Receiving one writes that check, and a change made here comes after it, unless the clock was set back in between.

**The migration may send back an older copy, once.** Nothing stored tells whether the last change of an automation this device runs was made here or received, nor of one whose other device had its clock ahead, or took it over from this one. Those are queued. If another device changed one after this device last pulled, and before it signs in again, that change is lost. Leaving them out was worse: a change made here would never be sent and nothing would say so, and an automation the first upload had not reached would never exist elsewhere, while the change lost is one the user made on another of their own computers and sees undone. The older app sent the same rows at the end of its upload.

Set aside: queueing at the sign-in the rows changed since the last one, which still trusts a date, sends back rows that were only received, and needs a mark for the uploads already under way; moving the automations before the phase where the pull starts, which an upload already past it would skip.
