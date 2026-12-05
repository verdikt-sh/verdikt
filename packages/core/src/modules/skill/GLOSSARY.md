# Skill

A skill is a named set of instructions of Claude Code that a prompt calls with `/` and its name. `ListSkillsQuery` lists the skills offered for a repo from three sources: `SkillService` reads the project skills under the repo's root, the personal skills under the user's Claude Code folder and the organisation skills in the plugin clone `OrganisationPluginService` gives, through `SkillDiskPort`, which only reads files, and `SkillCatalogDomainService` holds the rules: which name a skill takes, which ones are left out, and which one wins when two share a name (ADR-0047).

## Language

**Skill**:
A named set of instructions of Claude Code that a prompt calls by typing `/` and its name.
_Avoid_: command, slash command, prompt template

**Project skill**:
A skill that belongs to one repo and is shared with everyone who works on it.
_Avoid_: repo skill, local skill

**Personal skill**:
A skill that belongs to the user, offered in every repo.
_Avoid_: user skill, global skill

**Organisation skill**:
A skill of the organisation plugin, offered in every repo under the plugin's namespace, as `/<namespace>:<skill>` (ADR-0156).
_Avoid_: team skill, shared skill, plugin skill
