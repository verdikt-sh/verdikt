import { SYNC_UPLOAD_PHASES } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import {
  bootDocuments,
  type DocumentBed,
} from "@repo/core/test-utils/document-testing";
import {
  soloServerModules,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MEMBER = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-000000000002",
};

describe("SyncOutboxesService", () => {
  let bed: DocumentBed;
  let outboxes: SyncOutboxesService;

  beforeEach(async () => {
    bed = await bootDocuments({
      imports: [
        ...soloServerModules(),
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
      overrides: withoutComputerName(),
    });
    outboxes = bed.module.get(SyncOutboxesService);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("uploads the document kinds after the comments, the displayed ones first, then markdown, html, images, PDFs and other files, the activity of tasks after them, and the automations last", () => {
    expect(SYNC_UPLOAD_PHASES.slice(6)).toEqual([
      "displayed",
      "markdown",
      "html",
      "image",
      "pdf",
      "other-file",
      "activities",
      "automations",
    ]);
  });

  it("hands out one outbox per upload phase, each sending its own mutation", () => {
    expect(SYNC_UPLOAD_PHASES.map((phase) => outboxes.of(phase).name)).toEqual([
      "task.save",
      "task.label",
      "labelName.save",
      "commentThread.save",
      "comment.save",
      "commentThread.resolve",
      "document.save",
      "document.save",
      "document.save",
      "document.save",
      "document.save",
      "document.save",
      "taskActivity.save",
      "automation.save",
    ]);
  });

  it("counts as waiting the tasks, threads and comments queued, never the labels, the resolutions nor the documents", async () => {
    SYNC_UPLOAD_PHASES.forEach((phase, index) => {
      vi.spyOn(outboxes.of(phase), "waiting").mockResolvedValue(10 ** index);
    });

    await expect(outboxes.waiting(MEMBER)).resolves.toBe(11_001);
  });

  it.each(SYNC_UPLOAD_PHASES)(
    "counts a write as waiting in all while the %s outbox alone holds one",
    async (holding) => {
      for (const phase of SYNC_UPLOAD_PHASES) {
        vi.spyOn(outboxes.of(phase), "waiting").mockResolvedValue(
          phase === holding ? 1 : 0,
        );
      }

      await expect(outboxes.waitingInAll(MEMBER)).resolves.toBe(1);
    },
  );

  it("counts nothing waiting in all once every outbox is empty", async () => {
    for (const phase of SYNC_UPLOAD_PHASES) {
      vi.spyOn(outboxes.of(phase), "waiting").mockResolvedValue(0);
    }

    await expect(outboxes.waitingInAll(MEMBER)).resolves.toBe(0);
  });
});
