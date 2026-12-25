import {
  DEFAULT_DOCUMENT_SETTINGS,
  DOCUMENT_KINDS,
} from "@repo/server-contract/document-path";
import { describe, expect, it } from "vitest";

import { DocumentSaveReader } from "~/sync/domain/mutation/document-save.mutation";

const HASH = "a".repeat(64);

function save(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "01970000-0000-7000-8000-000000000010",
    visibility: "private",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    taskId: "01970000-0000-7000-8000-000000000001",
    path: ".verdikt/tasks/a/report.pdf",
    contentHash: HASH,
    size: 10,
    ...overrides,
  };
}

describe("DocumentSaveReader", () => {
  const reader = new DocumentSaveReader(DEFAULT_DOCUMENT_SETTINGS);

  it("reads the row of a document of a kind the server keeps", () => {
    expect(reader.read(save({}))?.args.path).toBe(
      ".verdikt/tasks/a/report.pdf",
    );
  });

  it("targets its own row, under a task only its owner may write to", () => {
    expect(reader.read(save({}))).toMatchObject({
      target: { table: "document", id: save({}).id },
      parent: { table: "task", id: save({}).taskId, attach: "owner" },
    });
  });

  it("refuses the row of a kind the server does not keep", () => {
    expect(reader.read(save({ path: ".verdikt/tasks/a/bundle.zip" }))).toBe(
      null,
    );
  });

  it("refuses the row of a document larger than the server keeps", () => {
    expect(
      reader.read(save({ size: DEFAULT_DOCUMENT_SETTINGS.maxBytes + 1 })),
    ).toBe(null);
  });

  it("refuses the row of a hidden file", () => {
    expect(reader.read(save({ path: ".verdikt/tasks/a/.env" }))).toBe(null);
  });

  it.each([
    ".verdikt/tasks/a/.env",
    "/abs/plan.md",
    ".verdikt/tasks/../plan.md",
    ".verdikt/tasks/a/%2e%2e.md",
  ])(
    "refuses the row of %j, which has no kind, even on a server that keeps every kind, so every synced document has a kind",
    (path) => {
      const everyKind = new DocumentSaveReader({
        keptKinds: [...DOCUMENT_KINDS],
        maxBytes: DEFAULT_DOCUMENT_SETTINGS.maxBytes,
      });

      expect(everyKind.read(save({ path }))).toBe(null);
      expect(
        everyKind.read(save({ path, deletedAt: "2026-11-02T10:00:00.000Z" })),
      ).toBe(null);
    },
  );

  it("still reads the deletion of a document the server no longer keeps, so it leaves the server too", () => {
    const strict = new DocumentSaveReader({
      keptKinds: ["markdown"],
      maxBytes: 1,
    });

    expect(
      strict.read(save({ deletedAt: "2026-11-02T10:00:00.000Z", size: 10 })),
    ).not.toBeNull();
  });
});
