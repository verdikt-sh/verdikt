---
status: accepted
---

# 0268 — Flows, skills and MCP servers come from the repo or the user

[ADR-0162](0162-organisation-skills-and-flows-come-from-a-plugin-repository.md) let an organisation publish a plugin repository, which each device cloned and offered in every repo. It gave a third place to look for a flow, a skill or an MCP server, a clone to fetch in the background, a server variable to set and names with a namespace, for what a team already shares by committing it to its repos. This replaces ADR-0162 whole.

**Two places, no third.** A flow is a project flow, in `.verdikt/flows/` of the repo, or a personal one, in `~/.verdikt/flows/`. A skill is a project skill or a personal one. The repo's skills are listed first; a personal skill still wins a name it shares with one of the repo, as in [ADR-0047](0047-skills-are-read-from-their-files.md). Sessions no longer get an organisation's plugin.

**MCP servers have a personal file too.** `~/.verdikt/mcp.yaml` has the format of the repo's `.verdikt/mcp.yaml` and holds in every repo. The repo's declaration wins a name both hold, the opposite of flows and skills: a flow of the repo was written against the server the repo declares, and the same step must reach the same server on each member's device. A server found in neither file is a flow problem that names both.

**A personal server that runs a command asks for approval**, unlike a personal script ([ADR-0205](0205-a-flow-start-asks-once-for-every-untrusted-script.md)). A script is read in a flow the user wrote; an MCP configuration is most often pasted from a page, and what it names is code the user may never have read. The text approved is that of [ADR-0235](0235-the-files-a-local-mcp-server-runs-are-trusted-like-scripts.md), plus the files outside the repo that a personal declaration names by an absolute path, when they end like code or lie in the user's home folder with no extension. The question comes back when one of them changes.

**A personal flow is judged in each repo apart.** It may name a server or a skill one repo has and another lacks, so the Flows page names the repos it is not ready in, and calls it ready only where all it needs is there. New task shows the problem of the repo the user chose.

**What was written before still opens.** The level `organisation` stays in the rows of flow runs and of skill uses, which the task page and the insights read; nothing new is written with it. A run under way that an organisation flow started goes on from its snapshot. One launched before skills were frozen ([ADR-0252](0252-a-flow-run-keeps-the-skills-it-was-launched-with.md)) finds its skill in the clone an earlier Verdikt left in `organisation-plugins/`, which is only read: no longer fetched, and never deleted, since Verdikt removes no file it cannot tell the user has done with.

**The server names no plugin repository.** The variable `VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY` is gone; a server started with it still set ignores it. `organization.pluginRepository` stays an optional field of `account.me`, since the contract of the server only grows: a newer app ignores what an older server sends, and an older app reads a newer server as one that publishes no plugin.

This also changes, each staying accepted for the rest:

- [ADR-0180](0180-claude-code-plugin-files-tell-a-skills-level.md), in "The rule": no called skill is an organisation skill any more.
- [ADR-0222](0222-a-skill-step-reaches-its-mcp-servers-through-a-loopback-gateway-behind-a-step-token.md), in where servers are declared, and in "Set aside", at "MCP servers for a personal flow".
- [ADR-0183](0183-each-task-belongs-to-one-organisation.md), in step 5 of Disconnect: no clone is deleted.

Set aside: copying the organisation's flows into each repo on the user's behalf, which would write to repos no one asked to change; deleting the clones, which a run under way may still read; letting the personal file win a shared server name, which would make one flow reach two servers on two devices.
