---
status: accepted
---

# 0302 — Codex tells its tokens in the file its session is marked in

Codex sessions had a cost gap each: Verdikt read nothing from Codex. Codex writes each conversation it runs to a file of its own, a rollout, with one record per answer of the model, so the token source port gets a second adapter ([ADR-0295](0295-each-reply-of-an-agent-is-a-cost-entry-estimated-at-public-prices.md)). **No real Codex was run for this decision.** Every fact below was read in the source of Codex, at version 0.180.0 and at a few earlier ones, and in the public documentation of OpenAI.

**The session's id, in the instructions Verdikt already gives, says which file is its own.** Codex reports no path: Verdikt takes no hook from it ([ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md)), and it chooses the id of its conversation alone. So the developer instructions of a Codex session end with a line that names the session, its session mark, and Codex copies those instructions to the top of the file. The adapter looks in the folders of the day before, the day and the day after the start, since Codex names them in local time, and takes the one file whose developer message holds the mark. A subagent and a fork copy the mark too, so they are passed over by what their first line says; two files with the same mark leave a gap. This is not the computed path [ADR-0057](0057-the-host-keeps-a-copy-of-each-conversation.md) refuses: the file itself says whose it is. The path found is kept, so a file Codex deletes later is not a gap when it was already counted. A session started before the mark has a gap, and stays so.

**Only the record of one answer is counted.** A `token_usage_record` holds the tokens of one answer beside two running totals, of the turn and of the conversation, which are left alone. A compaction the conversation waits for, a resumed conversation and an answer cut by a limit each write a record of their own. The input holds the tokens read from the cache and those written to it, which are taken out of it; the output already holds the reasoning. Cache writes are counted at the price of thirty minutes, the default of OpenAI, as the file does not say when twelve hours were asked for. A record names its model only in recent versions; before, it is the one the turn names. A review by the guardian of Codex is told in its parent's file, and counted from there.

**The speed is the service tier of the last settings the conversation wrote for itself, and unknown before them.** Codex 0.164.0 and later write those settings with the first turn. In 0.153.4, 0.156.0 and 0.160.0, a conversation started with no setting of its own, such as a new subagent, writes none. The tier of its parent is not taken instead: a role, the request that starts the subagent or its model may change it, and the file does not say so. Nor does the line of a guardian's review say its speed. A reply whose speed is unknown keeps its tokens, and has an unknown cost.

**A subagent has a file of its own, that names the conversation it descends from.** One that starts from its parent's history may begin with a copy of it: a record belongs to the conversation it names, and the answers copied are left out until the first settings of its own.

**An answer without a record is said, never guessed.** Codex writes what the model said, then its record, then the outputs of the tools it called. An answer still without a record when such an output, the end of a turn, a new turn or the end of the file comes is a gap, for that part or for all of the session: a Codex stopped in the middle of an answer, one that is told no usage, or one older than the record, which came with version 0.153, in September 2026. An output that names no call is not such a sign: Codex writes some of them before the record. Nor is the message Codex itself writes at the end of a `/review`, whose tokens are in the reviewer's own file.

**A file in which nothing is understood is a gap too.** The older `token_count` events are not counted, as Codex repeats them and adding them up counts twice, but they are a sign: a total that grew with no record since the one before tells of tokens in a form the adapter does not know. So does a turn that ended with an answer in a file where no answer and no record was understood. A session stopped before any answer has neither sign, and no gap.

**Known cases stay silent or wrong**, as the file does not tell them:

- An answer of text or reasoning alone, cut by the network then asked again: the record of the second try covers the first.
- A compaction made in the background (`async_compaction`, off by default in 0.180.0): Codex writes its tokens in no record and no total.
- A speed that was not used: the settings hold the tier that was configured. Codex leaves it out of its requests when the model does not offer it or the feature is off, and OpenAI may serve another. Such a reply is priced at the configured speed, so too high for a fast one.

**A cold file is read compressed.** Codex may replace a file a week old by its `.zst`, and put it back when the conversation goes on. The place in the file is counted in the bytes of the text, so it holds through both. The file is kept under its plain name.

**Prices are those of the OpenAI API**, with their longer prompt above 272,000 tokens and their fast, flex and ultrafast speeds, whatever the user's plan. A model or a speed with no public price has an unknown cost, such as `gpt-5.5` at the fast speed above 272,000 tokens. The higher price of a data region is not counted, as the file does not name one.

To check once a real Codex can be used: that the mark reaches the file, a subagent, a compaction, a resumed conversation and a compressed file, each count against the usage page of OpenAI. Until then, a format that differs from its source gives a gap when no file is found, or when the file shows one of the signs above.

Set aside: telling the file by its folder and its start, which cannot tell two sessions started together, and takes for its own the file of another Codex when a session wrote none; reading the id Codex prints in the terminal, which is text for a person; `--thread-source`, which older versions refuse to start with; the hooks and `notify` of Codex, which would replace those of the user; reading the rest of what Codex keeps, its SQLite index included, whose shape changes with its versions.
