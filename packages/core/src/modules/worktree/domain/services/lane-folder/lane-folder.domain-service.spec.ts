import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";
import { describe, expect, it } from "vitest";

const TASK = "/home/me/Verdikt/worktrees/platform/fix";
const LANES = `${TASK}.lanes`;
const RUN = "0190a3c2-7c1d-7000-8000-000000000001";

describe("LaneFolderDomainService", () => {
  const folders = new LaneFolderDomainService();

  it("puts a lane worktree beside its task's worktree, under the run's key", () => {
    expect(
      folders.laneFolderOf({
        taskWorktree: TASK,
        runId: RUN,
        name: "parts-api",
      }),
    ).toBe(`${LANES}/0190a3c2/parts-api`);
    expect(folders.lanesFolderOf(TASK)).toBe(LANES);
  });

  it("lets a folder go only when it resolves strictly under the real lanes folder of its task", () => {
    const lane = `${LANES}/0190a3c2/parts-api`;
    const may = (path: string, realPath: string | null = path) =>
      folders.mayRemove({ path, realPath, realLanesFolder: LANES });

    expect(may(lane)).toBe(true);
    expect(may(LANES)).toBe(false);
    expect(may(`${TASK}/src`)).toBe(false);
    expect(may(`${TASK}.lanes-other/0190a3c2/parts-api`)).toBe(false);
    expect(may(`${LANES}/0190a3c2/../../fix/src`, `${TASK}/src`)).toBe(false);
    expect(may(`${LANES}/0190a3c2/parts-api/..`, `${LANES}/0190a3c2`)).toBe(
      false,
    );
    expect(may(lane, `${TASK}/src`)).toBe(false);
    expect(may(lane, null)).toBe(false);
    expect(may("fix.lanes/0190a3c2/parts-api")).toBe(false);
    expect(
      folders.mayRemove({ path: lane, realPath: lane, realLanesFolder: null }),
    ).toBe(false);
  });
});
