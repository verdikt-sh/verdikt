import { AgentSkillsUnreadException } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { CodexSkill } from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  fakeCodexCliOf,
  fakeShellOf,
} from "@repo/core/test-utils/codex-testing";
import {
  bootSkills,
  IN_MEMORY_HOME,
  SKILL_BED_ROOT,
  type SkillBed,
} from "@repo/core/test-utils/skill-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const WORK_TREE = "/worktrees/fix-login";

function skillAt(name: string, root = SKILL_BED_ROOT): CodexSkill {
  return {
    name,
    description: `${name} it.`,
    scope: "repo",
    file: `${root}/.agents/skills/${name}/SKILL.md`,
  };
}

describe("AgentSkillService, through SkillService", () => {
  let bed: SkillBed;

  beforeEach(async () => {
    bed = await bootSkills();
    fakeShellOf(bed.module).runnables.add("/usr/bin/codex");
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "of-another-agent", text: "" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function offered(taskId: string | null = null, agent = "codex") {
    return bed.module.get(SkillService).offeredBy({
      agent,
      repoId: bed.repoId,
      start: { startRef: null, taskId },
    });
  }

  function startsWith(paths: readonly string[] | null): void {
    const repos = bed.module.get(RepoService);
    vi.spyOn(repos, "startAt").mockResolvedValue({
      ref: "origin/main",
      commit: COMMIT,
      refFile: `${SKILL_BED_ROOT}/.git/refs/remotes/origin/main`,
    });
    vi.spyOn(repos, "baseFiles").mockImplementation(({ folder, keep }) =>
      Promise.resolve(
        paths
          ?.filter((path) => path.startsWith(`${folder}/`))
          .map((source) => ({
            path: source.slice(folder.length + 1),
            source,
            text: "",
            bytes: Buffer.from(""),
            executable: false,
          }))
          .filter(({ path }) => keep(path)) ?? null,
      ),
    );
  }

  it("are the ones the agent tells, the project's first, without a name no prompt can hold", async () => {
    fakeCodexCliOf(bed.module).skills = [
      { ...skillAt("write", IN_MEMORY_HOME), scope: "user" },
      { ...skillAt("two words"), scope: "user" },
      { ...skillAt("tools:ask", "/plugins"), scope: "user", description: " " },
      skillAt("review"),
    ];

    await expect(offered()).resolves.toEqual({
      skills: [
        { name: "review", description: "review it.", level: "project" },
        { name: "tools:ask", description: null, level: "personal" },
        { name: "write", description: "write it.", level: "personal" },
      ],
      outranked: [],
      folders: {
        project: [".agents/skills"],
        personal: ["/plugins/.agents/skills", "~/.agents/skills"],
      },
    });
    expect(fakeCodexCliOf(bed.module).asked).toEqual([
      `skills ${SKILL_BED_ROOT}`,
    ]);
  });

  it("leaves out a project skill the task to start would not have", async () => {
    fakeCodexCliOf(bed.module).skills = [
      skillAt("review"),
      skillAt("draft"),
      skillAt("shared", "/elsewhere"),
    ];
    startsWith([".agents/skills/review/SKILL.md"]);

    const { skills } = await offered();

    expect(skills.map(({ name }) => name)).toEqual(["review", "shared"]);
  });

  it("keeps them all when git cannot read the start of the task", async () => {
    fakeCodexCliOf(bed.module).skills = [skillAt("review"), skillAt("draft")];
    startsWith(null);

    const { skills } = await offered();

    expect(skills.map(({ name }) => name)).toEqual(["draft", "review"]);
  });

  it("reads the folder of a task that has one, whatever its start held", async () => {
    vi.spyOn(bed.module.get(WorktreeService), "repoPlaceOf").mockResolvedValue({
      path: WORK_TREE,
      repoId: bed.repoId,
    });
    fakeCodexCliOf(bed.module).skills = [skillAt("draft", WORK_TREE)];
    startsWith([]);

    const { skills } = await offered(TASK_ID);

    expect(skills.map(({ name }) => name)).toEqual(["draft"]);
    expect(fakeCodexCliOf(bed.module).asked).toEqual([`skills ${WORK_TREE}`]);
  });

  it("refuses, rather than tell an empty list, when the agent gives no answer", async () => {
    fakeCodexCliOf(bed.module).skills = null;

    await expect(offered()).rejects.toBeInstanceOf(AgentSkillsUnreadException);
  });

  it("are the ones of the folders for an agent whose skills Verdikt reads itself", async () => {
    const { skills, folders } = await offered(null, "claude");

    expect(folders).toEqual({
      project: [".claude/skills"],
      personal: ["~/.claude/skills"],
    });

    expect(skills.map(({ name }) => name)).toEqual(["of-another-agent"]);
  });
});
