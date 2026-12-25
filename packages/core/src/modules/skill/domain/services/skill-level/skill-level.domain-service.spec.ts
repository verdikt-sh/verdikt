import {
  type SkillLevelSources,
  SkillLevelDomainService,
} from "@repo/core/modules/skill/domain/services/skill-level/skill-level.domain-service";
import { describe, expect, it } from "vitest";

const rule = new SkillLevelDomainService();

const FACTS: Omit<SkillLevelSources, "name"> = {
  personal: ["zebra-note", "review", "shared"],
  project: ["review", "deploy", "shared"],
  organisation: {
    namespace: "agent-skills",
    repository: "Northwind/Agent-Skills",
    skills: ["review", "triage", "lint", "audit"],
  },
  installed: [
    {
      key: "agent-skills@northwind",
      name: "agent-skills",
      githubRepository: "northwind/agent-skills",
      skills: ["triage"],
    },
    {
      key: "nw-tools@northwind",
      name: "northwind-tools",
      githubRepository: "northwind/agent-skills",
      skills: ["release"],
    },
    {
      key: "zp@zoo",
      name: "zp",
      githubRepository: "zoo/plugins",
      skills: ["okapi", "lint"],
    },
    {
      key: "zp@elsewhere",
      name: "zp",
      githubRepository: null,
      skills: ["okapi"],
    },
    {
      key: "lab@local",
      name: "lab",
      githubRepository: null,
      skills: ["probe", "ferret"],
    },
    {
      key: "kit@zoo",
      name: "kit",
      githubRepository: "zoo/plugins",
      skills: ["ferret", "solo"],
    },
  ],
  enabled: new Set(["lab@local", "kit@zoo"]),
};

describe("SkillLevelDomainService", () => {
  it.each([
    { name: "deploy", level: "project", why: "a project skill" },
    { name: "zebra-note", level: "personal", why: "a personal skill" },
    { name: "shared", level: "personal", why: "personal wins over project" },
    { name: "unknown", level: "personal", why: "a name nobody offers" },
    {
      name: "agent-skills:review",
      level: "organisation",
      why: "the organisation namespace",
    },
    {
      name: "northwind-tools:release",
      level: "organisation",
      why: "a plugin installed from the server's plugin repository, whatever its case",
    },
    { name: "lab:probe", level: "project", why: "a plugin the repo enables" },
    { name: "zp:okapi", level: "personal", why: "a plugin the user installed" },
    { name: "nope:okapi", level: "personal", why: "a plugin nobody installed" },
    { name: ":review", level: "personal", why: "an empty namespace" },
    {
      name: "release",
      level: "organisation",
      why: "the one plugin offering it comes from the server's plugin repository",
    },
    {
      name: "audit",
      level: "organisation",
      why: "only the organisation plugin offers it, installed or not",
    },
    {
      name: "triage",
      level: "organisation",
      why: "the organisation plugin and its installed copy are one plugin",
    },
    {
      name: "probe",
      level: "project",
      why: "the one plugin offering it is enabled by the repo",
    },
    {
      name: "solo",
      level: "project",
      why: "the one plugin offering it is enabled by the repo",
    },
    {
      name: "okapi",
      level: "personal",
      why: "the one plugin offering it is the user's",
    },
    { name: "lint", level: "personal", why: "two plugins offer it" },
    { name: "ferret", level: "personal", why: "two enabled plugins offer it" },
  ])("gives $name the level $level: $why", ({ name, level }) => {
    expect(rule.levelOf({ name, ...FACTS })).toBe(level);
  });

  it("gives a plugin skill the personal level when the organisation has no plugin", () => {
    expect(
      rule.levelOf({
        ...FACTS,
        name: "agent-skills:review",
        organisation: null,
      }),
    ).toBe("personal");
    expect(rule.levelOf({ ...FACTS, name: "triage", organisation: null })).toBe(
      "personal",
    );
  });

  it("gives the organisation level to a plugin of a one-letter namespace nobody installed", () => {
    const organisation = { namespace: "n", repository: "n/n", skills: ["fix"] };

    expect(
      rule.levelOf({ ...FACTS, name: "n:fix", organisation, installed: [] }),
    ).toBe("organisation");
    expect(
      rule.levelOf({ ...FACTS, name: "fix", organisation, installed: [] }),
    ).toBe("organisation");
  });

  it("gives the project level to a plugin the repo enables even without an organisation", () => {
    expect(
      rule.levelOf({ ...FACTS, name: "lab:probe", organisation: null }),
    ).toBe("project");
  });
});
