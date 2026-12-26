import {
  type SkillLevelSources,
  SkillLevelDomainService,
} from "@repo/core/modules/skill/domain/services/skill-level/skill-level.domain-service";
import { describe, expect, it } from "vitest";

const rule = new SkillLevelDomainService();

const FACTS: Omit<SkillLevelSources, "name"> = {
  personal: ["zebra-note", "review", "shared"],
  project: ["review", "deploy", "shared"],
  installed: [
    {
      key: "agent-skills@northwind",
      name: "agent-skills",
      skills: ["triage"],
    },
    {
      key: "nw-tools@northwind",
      name: "northwind-tools",
      skills: ["release"],
    },
    {
      key: "zp@zoo",
      name: "zp",
      skills: ["okapi", "lint"],
    },
    {
      key: "zp@elsewhere",
      name: "zp",
      skills: ["okapi"],
    },
    {
      key: "lab@local",
      name: "lab",
      skills: ["probe", "ferret"],
    },
    {
      key: "kit@zoo",
      name: "kit",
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
      name: "northwind-tools:release",
      level: "personal",
      why: "a plugin installed from the organisation's repository",
    },
    { name: "lab:probe", level: "project", why: "a plugin the repo enables" },
    { name: "zp:okapi", level: "personal", why: "a plugin the user installed" },
    { name: "nope:okapi", level: "personal", why: "a plugin nobody installed" },
    { name: ":review", level: "personal", why: "an empty namespace" },
    {
      name: "release",
      level: "personal",
      why: "the one plugin offering it is the user's",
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
});
