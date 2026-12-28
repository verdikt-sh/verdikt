---
status: accepted
---

# 0320 — A device exchanges costs beside the sync, and marks what it received

[ADR-0300](0300-the-server-keeps-costs-as-slots-always-and-forgets-them-on-request.md) says what the server keeps. This record says how a device sends its costs and holds those of others.

**Costs have their own lane, after the sync.** The sync module only publishes `OrganisationReachedEvent`, once it has pulled what the server announced, and the cost module sends and pulls then. No phase of the sync waits for thousands of slots, and `sync` does not import `cost`. A slot is queued in the transaction that writes it, once the organisation has a cost exchange; the exchange opens the first time a server that takes costs is reached, and queues what was counted before. So a server updated later gets everything, and no migration has to guess.

**Received costs live in the tables of the counted ones, with a mark.** One report reads both with the same queries, so two devices show the same total. The mark keeps them out of what only this device may do: count again, move with a task, be sent. What this device counted wins over its own slots coming back.

**A task that goes back to Personal is forgotten before anything else is sent.** The request waits in an outbox, so a return made offline is kept, and a task that joins the organisation again counts again. Only the move of a task changes the organisation of what is already counted: a reading that ends after the return leaves it in place, so the move still sees which organisation to ask. Each slot counts the times it was queued, so the late answer to an earlier send never clears a newer one.

**A device that no longer has the task follows too.** The others learn from the marker of the server that the organisation forgot a task. One that still has the task follows its return; one that does not gives what it counted there back to Personal, so every device shows the same total for the organisation.

**The name of a shared task stays when the task leaves the sync window.** The team module keeps it in `shared_task_name`, the member's own tasks of another device included; a task never heard of reads "Unknown task", since this device cannot say it was deleted.

The trade-off: Personal is not shared, so what each device counted in a task that goes back to Personal is only on that device afterwards. If the task joins the organisation again, what a device without the task counted stays in its Personal.

Set aside: the costs as a phase of the sync with its mutations, which would hold tasks and comments behind them; separate tables for received costs, which would double every query of the report.
