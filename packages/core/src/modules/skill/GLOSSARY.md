# Skill

A skill is a named set of instructions a coding agent follows, which a prompt calls with the **Skill sign** of its agent and its name. `ListSkillsQuery` lists the skills offered for a repo to the agent it names, from the **Skill source** of that agent (ADR-0330), or, when it names none, those Verdikt reads itself (ADR-0333): `AgentSkillService` takes the list an agent answers itself, for the worktree of the task or the root of the repo, without the project skills the start of a new task would not have, and an agent without a source has none. Each list also names the folders its skills come from. For an agent whose folders Verdikt reads, there are two of them: `SkillService` reads the project skills of the repo at its start branch (ADR-0268), through `RepoService.baseFiles`, or under its root when it has none (ADR-0190), and the personal skills under the user's Claude Code folder, through `SkillDiskPort`, which only reads files, and `SkillCatalogDomainService` holds the rules: which name a skill takes, which ones are left out, which one wins when two share a name (ADR-0047), the project skills a personal one outranks being listed apart for a flow that asks for a skill (ADR-0276), and the **Skill level** each listed skill carries, project ones first. `SkillService.levelOf` tells a called skill's level from the same folders, the skills `user-invocable: false` leaves out of the list included since an agent may still call them, and from Claude Code's plugin files, which `ClaudePluginsPort` reads, through the rule of `SkillLevelDomainService` (ADR-0180). `SkillService.frozen` reads the whole folder of the skills a flow launch names, the first shelf that has one winning, and `SkillVersionDomainService` gives each its digest; `SkillStorePort` keeps each **Skill version** once and lays those of a run in a plugin folder for Claude Code (ADR-0252). `SkillService.changedIn` compares the project skills of the working tree with those of a commit, file by file, for the local copy of a flow. `SkillService.fileOf` names the `SKILL.md` of a skill called by name, for a Codex step of a run launched before skills were frozen: the file of the skill `SkillCatalogDomainService` keeps for that name from the same two sources, the project ones read on disk in the worktree the step runs in, or else the file `KeptSkillService` finds in a **Kept plugin** (ADR-0227).

## Language

**Skill**:
A named set of instructions a coding agent follows, which a prompt calls by the sign of its agent and its name, such as `/tdd` or `$tdd`.
_Avoid_: command, slash command, prompt template

**Project skill**:
A skill that belongs to one repo and is shared with everyone who works on it.
_Avoid_: repo skill, local skill

**Personal skill**:
A skill that belongs to the user, offered in every repo.
_Avoid_: user skill, global skill

**Organisation skill**:
A skill named `<namespace>:<skill>` that a past run or skill use took from an organisation's plugin repository (ADR-0273).
_Avoid_: team skill, shared skill, plugin skill

**Installed plugin**:
A Claude Code plugin the user installed from a marketplace, whose skills a session may call beside Verdikt's own (ADR-0180).
_Avoid_: marketplace plugin, third-party plugin, extension

**Kept plugin**:
The folder of an organisation's plugin still on this device, which holds the skills of a run without skill versions.
_Avoid_: plugin clone, plugin cache

**Skill version**:
The whole folder of a skill as it was when a flow was launched, named by the digest of its files, so runs that share it keep one copy (ADR-0252).
_Avoid_: skill copy, skill snapshot

**Skill shelf**:
A place a launch looks for a skill in, such as a repo at a commit, its working tree or the personal folder.
_Avoid_: skill root, skill location

**Skill level**:
Where a skill comes from, project or personal, or organisation for a use of before (ADR-0273).
_Avoid_: skill scope, skill source, tier
