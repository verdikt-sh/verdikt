import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ListSkillsQuery } from "@repo/core/modules/skill/queries/list-skills/list-skills.query";
import {
  bootSkills,
  SKILL_BED_ROOT,
  type SkillBed,
} from "@repo/core/test-utils/skill-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("ListSkillsQueryHandler", () => {
  let bed: SkillBed;

  beforeEach(async () => {
    bed = await bootSkills();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("answers the skills of a repo, by name", async () => {
    bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
      { folder: "tdd", text: "---\ndescription: Red, then green.\n---\n" },
      { folder: "create-plan", text: "Plan.\n" },
    ]);

    await expect(
      bed.queries.execute(
        new ListSkillsQuery({
          startRef: null,
          taskId: null,
          repoId: bed.repoId,
          agent: "claude",
        }),
      ),
    ).resolves.toEqual({
      skills: [
        { name: "create-plan", description: "Plan.", level: "project" },
        { name: "tdd", description: "Red, then green.", level: "project" },
      ],
      outranked: [],
      folders: {
        project: [".claude/skills"],
        personal: ["~/.claude/skills"],
      },
    });
  });

  it("refuses a repo that is gone", async () => {
    await expect(
      bed.queries.execute(
        new ListSkillsQuery({
          startRef: null,
          taskId: null,
          repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          agent: "claude",
        }),
      ),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });
});
