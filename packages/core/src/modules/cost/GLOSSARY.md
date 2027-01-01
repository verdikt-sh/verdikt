# Cost

What each reply of a coding agent cost, counted on this device from the conversation files its agent writes. `TokenReadingService` hears the end of a reply, of a subagent and of a session, and a conversation a session left with `/clear`, and asks `ConversationReadingService` for what the conversation file holds since the last **Token reading**: at once, then once more shortly after, since an agent may still be writing the end of its reply. A reading waits for nothing but the work of the tasks whose sessions have the conversation, most often one: `CostQueueService` holds that order, and lets an organisation that is left go alone. Conversations are read through the **Token source** `AgentProviderService.costOf` gives for the session's agent, beside its prices (see [Agent provider](../agent-provider/GLOSSARY.md), ADR-0335); an agent that gives none has nothing to count, so its sessions have no cost and no **Cost gap**. A session names its conversation file; a step an earlier version of Verdikt played with `codex exec` does not (ADR-0345), so the token source of Codex finds the one that holds the **Session mark** of the session (see [Session](../session/GLOSSARY.md)), and `ConversationFileService` keeps it (ADR-0302). `CostRecordService` gives each reply to the session that had the conversation when it was said, as its **Conversation holds** tell (see [Session](../session/GLOSSARY.md)), in the task of that session, leaves out one said while no session had it, such as in a terminal outside Verdikt once the session had ended, but for a subagent begun before, writes it as one **Cost entry** at its **Cost place**, with its cost from the **Price** of its day that `PriceDomainService` finds among those of its agent, and adds nothing for a reply already counted: its highest counts win, and a copy of it in a resumed conversation stays with the session that said it first. `CostEntryRepository` writes the entries, their **Cost slots** and how far the file is read in one transaction, so a stop in the middle loses and doubles nothing.

What could not be counted is said, never taken for zero: once a conversation is read to its end, `CostGapService` opens or closes the **Cost gap** of each of its sessions by the rules of `CostGapDomainService`, and only then marks the conversation settled, as of the moment its reading began (ADR-0296). A conversation a session leaves is noted at once, until a reading begun after that settles it, so a stop loses nothing. A reply heard to end well after the last one the file told was not told, so a session already counted can still have a gap. At each start `CostCatchUpService` does the **Catch-up**, behind the app and a few hundred lines at a time. A task that moves to an organisation, comes back to Personal, or whose organisation is left takes its past costs and gaps along: `CostOwnerService` follows it. Only work done in a Verdikt session is counted, since only a session names its conversation file (ADR-0057) and has its conversation no longer than its **Conversation hold** (ADR-0295). The conversations stay on the device; only the sums of an organisation's tasks leave it.

**What an organisation shares.** `CostSyncService` keeps one **Cost exchange** per organisation once its server takes costs, and follows `OrganisationReachedEvent`, so it never speaks before the sync (ADR-0320). It sends what waits at once, then every ten seconds at most: the tasks to forget first, then the **Cost slots** this device counted and what it knows of their sessions, by pages of 500 that `CostOutboxService` reads. A slot is queued in the transaction that writes it, and opening an exchange queues what was counted before; `ResendStartedEvent` opens it again, keeping the tasks to forget, since a server restored from a backup lost what this device had sent (ADR-0324). An app that quit before it did so opens it again at the next `OrganisationReachedEvent`, which says when the last **Resend** started: an exchange keeps the start of the one it was last opened for, and any other start opens it again, whatever the clock did. The name of a personal flow, of its step and of a personal skill stays here, and so does the title of a session that plays a personal flow, or of any session while its conversations are not sent to that organisation, since a title says what was asked: turned off, the titles already sent are blanked (ADR-0355). It then pulls: an owner or an admin gets the costs of every member, a member those of their other devices, and what this device counted itself is left alone. When the server answers `me`, the costs of the others are deleted. A task that goes back to Personal takes its past costs out of the organisation: `CostEntryRepository.moveTask` is the one place that asks for it, and recording a reply never moves what is already counted. Costs turned off, or a server with no room for them, stop the sending of slots and sessions alone, which wait where they are: the pull and the tasks to forget go on (ADR-0355). A device that no longer has the task gives what it counted there back to Personal once it hears the organisation forgot it.

`CostReadService` says what a task cost as one **Amount**, then one for each run, each attempt of a step and each session, all from the same places, so the steps and the sessions outside a run add up to the task. The amount of a **Child run** (see [Flow](../flow/GLOSSARY.md)) names the attempt that started it, so a flow step played again keeps what its earlier child runs cost. A person reads their own costs, from all their devices: `CostReaderService` names them in each organisation, and in Personal, which holds what belongs to no organisation still attached; an owner or an admin reads everyone’s in the **Cost report** of the organisation, and on the page of each of its tasks, a colleague's included, once its server gave them. A task the person did not work on, and whose costs they may not read, has no cost to show. `CostWatchService` tells who watches each time a cost, a gap or an owner changes, and the page reads again.

`CostReportService` answers the **Cost report** in three reads, whatever the number of tasks: the costs of each **Cost place** over the period, and over the one before when it is asked; the costs of each quarter of an hour at the places the filters keep, for the bars; then the names of the tasks, sessions and organisations in the answer, which `CostNamesService` gives. When a label is asked for, `CostLabelsService` reads the labels of the tasks first, and `CostLabelDomainService` has a grouping or a filter on a label that was renamed follow its new name, so the report says back what it was grouped and kept by. `CostGroupDomainService` holds what each **Cost dimension** reads in a cost and how it is named, `CostTableDomainService` builds the rows and the bars, and `CalendarDomainService` says which day, week or month a moment falls in where the reader is. A row holds one group and the rows add up to the total, whatever the dimension, so what has no flow or no skill has its row too. A **Cost gap** is said whenever its time meets the period, on the first day they share.

## Language

**Cost**:
What the work of an agent would have been charged at the public price of its model, whatever the user's plan. It is an estimate in US dollars, kept in billionths of a dollar.
_Avoid_: spend, spending, usage, bill

**Cost entry**:
One reply of an agent, one compaction of its conversation or the web searches of one tool call, with its tokens and its cost, kept once however many conversation files hold it. Its id is the agent's name and the id the agent gave the reply or the call.
_Avoid_: usage record, line, transaction

**Cost place**:
Where a cost falls: the organisation and the member, the task, the session, the step of the run it plays with its attempt, the skill, the agent and the model. Every cost entry and every **Cost slot** names one.
_Avoid_: bucket, context

**Cost slot**:
The sum of the cost entries of one **Cost place** over fifteen minutes, starting on a quarter of an hour. It says how many of its replies have no known price, which are never counted as zero.
_Avoid_: roll-up, time bucket, aggregate

**Cost space**:
Personal or an organisation, with the date its costs are counted since: thirty days before the first reading, the same for all of them.
_Avoid_: account, workspace

**Cost exchange**:
What this device shares of its costs with one organisation and holds of the others': as which member, whose costs the server gives it (`me` or `everyone`), how far it has pulled and when it last did, and the **Resend** it was last opened for.
_Avoid_: cost sync, cost account

**Price**:
What a model charges for a million tokens of each kind, from a date on, at one speed. A model or a speed with no price leaves its replies counted with an unknown cost.
_Avoid_: rate, tariff

**Token reading**:
One pass over a conversation from where the last one stopped, with the replies it found and where to go on from. It holds a few hundred lines at most, those of its subagents included, so a long conversation takes several.
_Avoid_: scan, import, sync

**Cost gap**:
A time during which a session worked and its cost could not be counted, in whole or in part, with the reason, such as a file that is gone, a conversation that is only on the server or a format it does not know. It closes by itself once the conversation is read.
_Avoid_: missing cost, hole, error

**Amount**:
What a group of costs adds up to, with what is missing from it and why: a **Cost gap**, or a reply whose model has no known **Price**. It is unknown when nothing in it could be priced, never zero, and partial when some of it could.
_Avoid_: total, figure

**Cost report**:
What a person's costs add up to over a period, grouped by one **Cost dimension**, with one **Amount** for each group and for the whole. It covers Personal and every organisation still attached, or one of them.
_Avoid_: dashboard, statistics

**Cost dimension**:
What the costs of a **Cost report** are grouped by or kept by: a part of the **Cost place**, such as the task, the skill or the model, the repository of the task, the value its task has for one label key, or the day, week or month of the reader. A task has one value for a key, so its costs are never counted twice; those of a task without that key are in a row of their own.
_Avoid_: axis, facet, breakdown

**Catch-up**:
What is done at each start for the costs missed before: the conversations of the last thirty days not read to their end since their session last changed, replied in them or left them, or in a **Cost gap**, the replies whose **Price** is known since, and the tasks that changed owner.
_Avoid_: backfill, resync, recovery
