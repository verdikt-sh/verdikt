import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { PLUGIN_CLONE } from "@repo/core/test-utils/organisation-plugin-testing";
import {
  bootSkills,
  IN_MEMORY_HOME,
  SKILL_BED_ROOT,
  type SkillBed,
} from "@repo/core/test-utils/skill-testing";
import { afterEach, describe, expect, it } from "vitest";

const UNKNOWN_REPO = "0190a3c2-7b1e-7c00-8000-0000000000ff";

describe("SkillService", () => {
  let bed: SkillBed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the skills of the repo's root and of the user's Claude Code folder", async () => {
    bed = await bootSkills();
    bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
      { folder: "deploy", text: "Ship it.\n" },
      { folder: "tdd", text: "Project TDD.\n" },
    ]);
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "tdd", text: "Personal TDD.\n" },
    ]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([
      { name: "deploy", description: "Ship it." },
      { name: "tdd", description: "Personal TDD." },
    ]);
  });

  it("reads the personal skills from CLAUDE_CONFIG_DIR when the agent environment sets it", async () => {
    bed = await bootSkills({
      launchEnv: { CLAUDE_CONFIG_DIR: "/config/claude" },
    });
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "ignored", text: "" },
    ]);
    bed.disk.put("/config/claude/skills", [{ folder: "research", text: "" }]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([{ name: "research", description: null }]);
  });

  it("lists the skills of the organisation plugin under its namespace", async () => {
    bed = await bootSkills({ plugin: { namespace: "northwind" } });
    bed.disk.put(`${PLUGIN_CLONE}/skills`, [
      { folder: "review", text: "Review like Northwind.\n" },
    ]);
    bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "Project review.\n" },
    ]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([
      { name: "northwind:review", description: "Review like Northwind." },
      { name: "review", description: "Project review." },
    ]);
  });

  it("gives the organisation plugin's skills alone", async () => {
    bed = await bootSkills({ plugin: { namespace: "northwind" } });
    bed.disk.put(`${PLUGIN_CLONE}/skills`, [{ folder: "review", text: "" }]);
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "tdd", text: "" },
    ]);

    await expect(bed.module.get(SkillService).organisation()).resolves.toEqual([
      { name: "northwind:review", description: null },
    ]);
  });

  it("lists no organisation skill while the plugin is not cloned", async () => {
    bed = await bootSkills();
    bed.disk.put(`${PLUGIN_CLONE}/skills`, [{ folder: "review", text: "" }]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([]);
  });

  it("says a repo it does not know is gone", async () => {
    bed = await bootSkills();

    await expect(
      bed.module.get(SkillService).list(UNKNOWN_REPO),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });
});
