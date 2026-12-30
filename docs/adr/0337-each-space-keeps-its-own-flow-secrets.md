---
status: accepted
---

# 0337 — Each space keeps its own flow secrets

A flow secret was kept by its name alone, for the whole device. Two organisations working on the same repo, or an organisation and Personal, then read the same `SLACK_BOT_TOKEN`: a step of a task of one organisation could post with the token another organisation had typed, and deleting it in one place deleted it everywhere.

**A flow secret is kept by its space and its name.** The space is Personal or an organisation this device is attached to, as for the agent accounts of [ADR-0298](0298-each-space-has-its-own-agent-account-and-conversations-stay-with-the-account.md). The same name may hold one value in each space, and setting, replacing or deleting it in one leaves the others as they are. Nothing falls back from an organisation to Personal: a secret missing in a space is a **Missing secret** there, even when another space keeps it.

**A step or a tool call reads the space of its task.** The task module hands the flow secret module, at boot, through `FlowSecretService.spacesWith`, what tells the space of each task, as it does for the agent accounts. What has no task yet reads the space shown, which the task module hands in too, from `ServerService.shownOrganisation`, the one source the screen also reads: the secrets page, the start check of a flow about to start, the test of a script and a tool run by the user from its page. The procedures of the host take the space, or the task, the caller means, so the page asks for the space it shows.

**A person at the command line reaches every space; an agent only its task's.** `verdikt secret list` typed by a person lists the secrets of every space, each marked with its organisation, as `verdikt tool calls` does ([ADR-0336](0336-a-tool-call-keeps-the-organisation-it-was-made-in.md)). `verdikt secret set` and `delete` typed by a person write to the space shown, or to the one `--organization` names (`personal` for Personal), and say which one they wrote. An agent's commands reach the space of its task only, and refuse `--organization`: an agent of one organisation never reads or writes the secrets of another.

**A shelf kept before spaces is copied into every space that exists when it is first read.** No secret said who typed it, so no rule could tell which organisation it belonged to. Copying it into Personal and each attached organisation keeps every step that worked still working, and gives no space a value it could not already read; from then on, the copies are independent. An organisation attached later starts with no secret. Giving everything to Personal alone would have stopped every step of an organisation until its secrets were typed again; asking the user would have needed a screen for a question asked once.

**The shelf gains a version and the secrets file gains sections.** The keychain entry and `secrets.env` hold one shelf for every space. In the file, the lines before any `[organisation]` line are Personal and those after one belong to that organisation, so a hand-written file without sections stays Personal. A shelf read before spaces carries `bySpace: false` until it is copied, which writes it back at once. An older app reads the new version as a **Lost shelf**, so it refuses rather than hand one space's value to another.

**Retired values and masks stay shared.** A value is masked wherever it shows, whichever space kept it: masking a token of another organisation costs nothing, and not masking it would leak it.

Set aside: trusted scripts, whose trust is still kept by root, script and fingerprint for every space; a fix of its own is to key it by space too.
