import { createHash } from "node:crypto";

import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  DocumentSaveArgs,
  ShareableDocumentService,
} from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncDocumentCarryService } from "@repo/core/modules/sync/services/sync-document-carry/sync-document-carry.service";
import type { SyncPass } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import type { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const AT = "2026-11-14T10:00:00.000Z";

function hashOf(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function saved(id: string, content: string): DocumentSaveArgs {
  return {
    id,
    taskId: "task-1",
    path: `.verdikt/tasks/fix-the-login/${id}.md`,
    contentHash: hashOf(content),
    size: content.length,
    visibility: "organization",
    createdAt: AT,
    updatedAt: AT,
    deletedAt: null,
  };
}

function readFrom(files: ReadonlyMap<string, string>) {
  return ({ path }: { path: string }): Promise<Uint8Array | null> => {
    const content = files.get(path);
    return Promise.resolve(
      content === undefined ? null : new TextEncoder().encode(content),
    );
  };
}

describe("SyncDocumentCarryService", () => {
  let inWorktree: Map<string, string>;
  let kept: Map<string, string>;
  let sent: string[];
  let scanned: string[];
  let held: Set<string>;
  let carrier: SyncDocumentCarryService;

  beforeEach(() => {
    inWorktree = new Map();
    kept = new Map();
    sent = [];
    scanned = [];
    held = new Set();
    const documents = {
      read: readFrom(inWorktree),
      readKept: readFrom(kept),
      sendableOf: (_orgId: string, rows: readonly DocumentSaveArgs[]) =>
        Promise.resolve(new Set(rows.filter(({ id }) => !held.has(id)))),
      scan: (taskId: string) => {
        scanned.push(taskId);
        return Promise.resolve();
      },
    };
    const sync = {
      putDocument: ({ upload }: { upload: { hash: string } }) => {
        sent.push(upload.hash);
        return Promise.resolve({ ok: true, value: "stored" });
      },
    };
    carrier = new SyncDocumentCarryService(
      sync as unknown as SyncSessionService,
      documents as unknown as ShareableDocumentService,
      new LoggingService(new FakeLoggerAdapter()),
    );
  });

  function carried(rows: readonly DocumentSaveArgs[]) {
    const pass = {
      orgId: "org-1",
      organisation: { writer: { orgId: "org-1", owner: "member-1" } },
      signal: new AbortController().signal,
    } as unknown as SyncPass;
    return carrier
      .carry(
        pass,
        rows.map((args) => ({ args, revision: 1 })),
      )
      .then((entries) => entries.map(({ outcome }) => outcome.kind));
  }

  it("sends the copy kept of a document whose task is archived", async () => {
    const plan = saved("plan", "The plan");
    kept.set(plan.path, "The plan");

    await expect(carried([plan])).resolves.toEqual(["carried"]);

    expect(sent).toEqual([plan.contentHash]);
    expect(scanned).toEqual([]);
  });

  it("passes over a document found nowhere as it was saved, and sends the others", async () => {
    const changed = saved("changed", "Before");
    const plan = saved("plan", "The plan");
    kept.set(changed.path, "After");
    inWorktree.set(plan.path, "The plan");

    await carried([changed, plan]);

    expect(sent).toEqual([plan.contentHash]);
  });

  it("neither reads nor sends a document that waits", async () => {
    const plan = saved("plan", "The plan");
    inWorktree.set(plan.path, "The plan");
    held.add("plan");

    await expect(carried([plan])).resolves.toEqual(["waits"]);

    expect(sent).toEqual([]);
    expect(scanned).toEqual([]);
  });
});
