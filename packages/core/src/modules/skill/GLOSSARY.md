# Skill

A skill is a named set of instructions a coding agent follows, which a prompt calls with `/` and its name. `ListSkillsQuery` lists the skills offered for a repo from three sources: `SkillService` reads the project skills of the repo at its base ref, through `RepoService.baseFiles`, or under its root when it has none (ADR-0190), the personal skills under the user's Claude Code folder and the organisation skills in the plugin clone `OrganisationPluginService` gives, through `SkillDiskPort`, which only reads files, and `SkillCatalogDomainService` holds the rules: which name a skill takes, which ones are left out, and which one wins when two share a name (ADR-0047). `SkillService.levelOf` tells a called skill's level from the same folders and from Claude Code's plugin files, which `ClaudePluginsPort` reads, through the rule of `SkillLevelDomainService` (ADR-0180). `SkillService.fileOf` names the `SKILL.md` of a skill called by name, for a Codex step: the file of the skill `SkillCatalogDomainService` keeps for that name from the same three sources, the project ones read on disk in the worktree the step runs in (ADR-0227).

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
A skill of the organisation plugin, offered in every repo under the plugin's namespace, as `/<namespace>:<skill>` (ADR-0162).
_Avoid_: team skill, shared skill, plugin skill

**Installed plugin**:
A Claude Code plugin the user installed from a marketplace, whose skills a session may call beside Verdikt's own (ADR-0180).
_Avoid_: marketplace plugin, third-party plugin, extension

**Skill level**:
Where a called skill comes from, organisation, project or personal, which decides whether its use may leave the device (ADR-0180).
_Avoid_: skill scope, skill source, tier
