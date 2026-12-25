# Skill

A skill is a named set of instructions a coding agent follows, which a prompt calls with `/` and its name. `ListSkillsQuery` lists the skills offered for a repo from two sources: `SkillService` reads the project skills of the repo at its start branch (ADR-0265), through `RepoService.baseFiles`, or under its root when it has none (ADR-0190), and the personal skills under the user's Claude Code folder, through `SkillDiskPort`, which only reads files, and `SkillCatalogDomainService` holds the rules: which name a skill takes, which ones are left out, and which one wins when two share a name (ADR-0047). `SkillService.levelOf` tells a called skill's level from the same folders, the skills `user-invocable: false` leaves out of the list included since an agent may still call them, and from Claude Code's plugin files, which `ClaudePluginsPort` reads, through the rule of `SkillLevelDomainService` (ADR-0180). `SkillService.frozen` reads the whole folder of the skills a flow launch names, the first shelf that has one winning, and `SkillVersionDomainService` gives each its digest; `SkillStorePort` keeps each **Skill version** once and lays those of a run in a plugin folder for Claude Code (ADR-0252). `SkillService.changedIn` compares the project skills of the working tree with those of a commit, file by file, for the local copy of a flow. `SkillService.fileOf` names the `SKILL.md` of a skill called by name, for a Codex step of a run launched before skills were frozen: the file of the skill `SkillCatalogDomainService` keeps for that name from the same two sources, the project ones read on disk in the worktree the step runs in, or else the file `KeptSkillService` finds in a **Kept plugin** (ADR-0227).

## Language

**Skill**:
A named set of instructions a coding agent follows, which a prompt calls by typing `/` and its name.
_Avoid_: command, slash command, prompt template

**Project skill**:
A skill that belongs to one repo and is shared with everyone who works on it.
_Avoid_: repo skill, local skill

**Personal skill**:
A skill that belongs to the user, offered in every repo.
_Avoid_: user skill, global skill

**Organisation skill**:
A skill an organisation shared through a plugin repository an earlier Verdikt cloned, named `<namespace>:<skill>`. It is offered nowhere any more, only the runs and uses of before name it (ADR-0268).
_Avoid_: team skill, shared skill, plugin skill

**Installed plugin**:
A Claude Code plugin the user installed from a marketplace, whose skills a session may call beside Verdikt's own (ADR-0180).
_Avoid_: marketplace plugin, third-party plugin, extension

**Kept plugin**:
The folder of an organisation's plugin an earlier Verdikt left on this device, read only for the steps of a run launched from it before skills were frozen.
_Avoid_: plugin clone, plugin cache

**Skill version**:
The whole folder of a skill as it was when a flow was launched, named by the digest of its files, so runs that share it keep one copy (ADR-0252).
_Avoid_: skill copy, skill snapshot

**Skill shelf**:
A place a launch looks for a skill in, such as a repo at a commit, its working tree or the personal folder.
_Avoid_: skill root, skill location

**Skill level**:
Where a called skill comes from, project or personal, or organisation for a use of before (ADR-0268), which decides whether that use may leave the device (ADR-0180).
_Avoid_: skill scope, skill source, tier
