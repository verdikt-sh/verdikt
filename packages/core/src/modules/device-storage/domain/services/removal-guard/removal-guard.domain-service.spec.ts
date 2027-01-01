import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import { storedItem } from "@repo/core/test-utils/device-storage-testing";
import { describe, expect, it } from "vitest";

const TASK = "task";
const choices = new StorageChoicesDomainService();
const guard = new RemovalGuardDomainService(choices);

function pinned(...ids: string[]) {
  return choices.changed(choices.initial(), {
    type: "pin",
    items: ids.map((id) => ({ kind: "ignored-files", id })),
  });
}

describe("RemovalGuardDomainService", () => {
  it.each([
    { path: "web/dist", keeps: true, holds: false },
    { path: "web/dist/a.js", keeps: true, holds: false },
    { path: "WEB/Dist", keeps: true, holds: false },
    { path: "web", keeps: false, holds: true },
    { path: "web/dist2", keeps: false, holds: false },
  ])("says of $path: keeps $keeps, holds $holds", ({ path, keeps, holds }) => {
    const kept = guard.pathsKept(pinned(`${TASK}:web/dist`), TASK);

    expect(kept.keeps(path)).toBe(keeps);
    expect(kept.holds(path)).toBe(holds);
  });

  it("takes both ways of writing an accent for one path", () => {
    const kept = guard.pathsKept(pinned(`${TASK}:caf\u00E9`), TASK);

    expect(kept.keeps("cafe\u0301/a")).toBe(true);
  });

  it("keeps nothing of another task", () => {
    expect(guard.pathsKept(pinned(`${TASK}:a`), "other").keeps("a")).toBe(
      false,
    );
  });

  it("names the pin inside a folder git now ignores whole", () => {
    const item = storedItem({
      kind: "ignored-files",
      id: `${TASK}:build`,
      name: "build",
      taskId: TASK,
    });

    expect(guard.pinsOf(item, pinned(`${TASK}:build/kept`))).toEqual([
      { kind: "ignored-files", id: `${TASK}:build/kept` },
    ]);
  });
});
