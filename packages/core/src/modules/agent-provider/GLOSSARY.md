# Agent provider

Capability: hands the rest of Verdikt the coding agents it can run.

Each **Agent** is one module: it writes its **Description** in its own `domain/`, and its service answers `agent()`, an `AgentProviderPort`. `agent.catalog.ts` lists the descriptions, which a domain reads without starting anything, and `agent-provider.module.ts` binds each id to its module, which does not compile until every listed agent has one. `AgentProviderService` finds an agent by its id; no other module names the module of an agent (ADR-0335). `ListAgentsQuery` answers the descriptions and the capabilities without starting a program; `FindAgentQuery` looks for one agent and `ListAgentModelsQuery` reads its models and `ReadAgentSignInQuery` asks an agent whether it is signed in, each agent asked by itself so a slow program delays only its own answer. `DefaultAgentService` answers the **Default agent**, and `AgentProviderService.missing()` names the agents of a start that are not installed.

## Language

**Skill sign**:
The character a prompt puts before the name of a skill to call it, `/` for Claude Code and Grok and `$` for Codex (ADR-0330).
_Avoid_: skill prefix, trigger character, sigil

**Skill source**:
Where the skills of an agent are known from: folders Verdikt reads, or the list the agent answers for a folder without a turn (ADR-0330).
_Avoid_: skill provider, skill registry

**Agent**:
A coding agent Verdikt can start, known by an id that is stored and never given to another one, such as `claude`, `codex` or `grok`.
_Avoid_: vendor, engine, assistant

**Default agent**:
The agent that plays everything that names none, such as a step of a flow, a merge or an automation: the one chosen on this device when it is installed, or else the first one installed in the order of the catalogue (ADR-0333).
_Avoid_: task agent, main agent, fallback agent

**Model owner**:
The agent a model belongs to, told by how the name of the model starts, or none for a name no agent owns (ADR-0333).
_Avoid_: model vendor, model provider

**Agent provider**:
What one agent gives the rest of Verdikt: its description, how to find it, and each capability it has.
_Avoid_: driver, integration, backend

**Description**:
What is known of an agent before anything runs: its id, its names, its icon, how it is installed, its permission modes, where its skills and settings are, how the name of a model is written and what a step of a flow may ask of it.
_Avoid_: manifest, metadata

**Capability**:
Something an agent can do for Verdikt that another one may lack, such as holding a session, running the `verdikt` command in it, listing its models, offering accounts or having its cost counted.
_Avoid_: feature flag, support level

**Step capability**:
What an agent can do in a step of a flow: take MCP servers, go on from a conversation, run a workflow, or have its usage counted.
_Avoid_: feature, support, permission

**Token source**:
What an agent leaves on this device that says how many tokens each reply took. An agent gives it with the public prices of its models, or gives neither and has no cost (ADR-0295).
_Avoid_: usage source, spend source, transcript

**Ready agent**:
An agent whose program was found and whose options were accepted, which can be given one start.
_Avoid_: launcher, prepared command

**Missing agent**:
An agent a start needs whose program is not on this device, or that this version of Verdikt does not have, named with the command that installs it.
_Avoid_: unavailable agent, agent error

**Agent start**:
What a session asks of an agent for one start, in words no agent owns: the conversation to open, the prompt, the instruction, the hooks and the folders to load.
_Avoid_: launch options, command line

**Agent report**:
What one hook call of an agent says once that agent has read it: the event, the facts, what it asks the user and how a reply ended.
_Avoid_: hook payload, raw event

**Agent event**:
One thing that happened in a session, named by a word from a closed list no agent owns, such as a prompt submitted, a tool started or a reply ended.
_Avoid_: hook event, hook name

**Unattended run**:
One start of an agent with nobody at its terminal, which ends by itself and leaves a closing message. The agent may have one sentence to tell about the folder it runs in, which the terminal shows above what it prints, or one that says why it cannot play the step there, which fails the step before it starts (ADR-0329).
_Avoid_: headless run, batch run

**Print**:
One answer asked of an agent outside any session, for a report, or for a short title when the agent answers fast and cheaply enough to write them. An agent never titles the session of another.
_Avoid_: one-shot, completion
