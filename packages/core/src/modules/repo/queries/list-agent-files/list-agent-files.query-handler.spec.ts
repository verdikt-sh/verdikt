import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ListAgentFilesQuery } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.query";
import {
  bootTaskCreation,
  FAKE_HEAD,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/northwind-api";
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";

describe("ListAgentFilesQuery", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the agent files the repo holds at its base ref, each with its number of lines", async () => {
    const repo = await bed.addRepo({ root: ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: ROOT,
      commit: BASE_COMMIT,
      tree: {
        "AGENTS.md": "# Agents\n\nRun pnpm check.\n",
        "CLAUDE.md": "@AGENTS.md\n",
        "docs/CLAUDE.md": "not read at the root\n",
      },
    });

    await expect(
      bed.queries.execute(new ListAgentFilesQuery({ repoId: repo.id })),
    ).resolves.toEqual({
      files: [
        { path: "AGENTS.md", lines: 3 },
        { path: "CLAUDE.md", lines: 1 },
      ],
    });
  });

  it("reads them at the repo's checked out commit when it has no base ref", async () => {
    const repo = await bed.addRepo({ root: ROOT, originHead: null });
    bed.git.commitBase({
      root: ROOT,
      commit: FAKE_HEAD,
      tree: { ".claude/CLAUDE.md": "Line one\nLine two" },
    });

    await expect(
      bed.queries.execute(new ListAgentFilesQuery({ repoId: repo.id })),
    ).resolves.toEqual({ files: [{ path: ".claude/CLAUDE.md", lines: 2 }] });
  });

  it("lists nothing for a repo without agent files", async () => {
    const repo = await bed.addRepo({ root: ROOT, originHead: "origin/main" });

    await expect(
      bed.queries.execute(new ListAgentFilesQuery({ repoId: repo.id })),
    ).resolves.toEqual({ files: [] });
  });

  it("fails, rather than list nothing, when git cannot read the files", async () => {
    const repo = await bed.addRepo({ root: ROOT, originHead: "origin/main" });
    const broken = new Error("git cat-file failed");
    vi.spyOn(bed.git, "treeFile").mockRejectedValue(broken);

    await expect(
      bed.queries.execute(new ListAgentFilesQuery({ repoId: repo.id })),
    ).rejects.toBe(broken);
  });

  it("says a repo it does not know is gone", async () => {
    await expect(
      bed.queries.execute(
        new ListAgentFilesQuery({
          repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        }),
      ),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });
});
