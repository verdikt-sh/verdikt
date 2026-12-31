import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
  SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

const CLIENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000c1";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";

const DOCUMENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000e1";

const SAVED_AT = "2026-11-20T09:00:00.000Z";

const PLAN = new TextEncoder().encode("# Plan\n\nShip the sync.\n");

function hashOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const ROW = {
  visibility: "organization",
  createdAt: SAVED_AT,
  updatedAt: SAVED_AT,
  deletedAt: null,
};

function taskSave(id: number): SyncMutation {
  return {
    id,
    name: "task.save",
    args: { ...ROW, id: TASK_ID, title: "Fix the login" },
  };
}

function documentSave(
  id: number,
  {
    bytes,
    path = ".verdikt/tasks/fix-login/plan.md",
  }: { bytes: Uint8Array; path?: string },
): SyncMutation {
  return {
    id,
    name: "document.save",
    args: {
      ...ROW,
      id: DOCUMENT_ID,
      taskId: TASK_ID,
      path,
      contentHash: hashOf(bytes),
      size: bytes.length,
    },
  };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the documents half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let api: ServerApiPort;
    let session: SessionKey;

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      const file = join(directory, "test-server.json");
      await writeFile(file, JSON.stringify(SCRIPT));
      const reached = await reach(file);
      api = reached.api();
      const signedIn = await api.signIn(reached.origin, SIGN_IN);
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      session = { origin: reached.origin, token: signedIn.value.token };
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("gives back the bytes of a document once its row is saved", async () => {
      const put = await api.documents.put(session, {
        hash: hashOf(PLAN),
        kind: "markdown",
        bytes: PLAN,
      });
      const pushed = await api.pushMutations(session, {
        clientId: CLIENT_ID,
        mutations: [taskSave(1), documentSave(2, { bytes: PLAN })],
      });

      expect(put).toEqual({ ok: true, value: null });
      expect(pushed).toMatchObject({
        ok: true,
        value: { kind: "pushed", lastMutationId: 2 },
      });
      expect(await api.documents.list(session, TASK_ID)).toEqual({
        ok: true,
        value: [
          {
            id: DOCUMENT_ID,
            path: ".verdikt/tasks/fix-login/plan.md",
            contentHash: hashOf(PLAN),
            size: PLAN.length,
            updatedAt: SAVED_AT,
          },
        ],
      });
      expect(await api.documents.read(session, DOCUMENT_ID)).toEqual({
        ok: true,
        value: { kind: "markdown", bytes: PLAN },
      });
    });

    it("answers the same when the content is already there", async () => {
      const upload = {
        hash: hashOf(PLAN),
        kind: "markdown" as const,
        bytes: PLAN,
      };

      await api.documents.put(session, upload);

      expect(await api.documents.put(session, upload)).toEqual({
        ok: true,
        value: null,
      });
    });

    it("refuses content that does not match its hash", async () => {
      expect(
        await api.documents.put(session, {
          hash: "a".repeat(64),
          kind: "markdown",
          bytes: PLAN,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "hash-mismatch" });
    });

    it("refuses content that is not text", async () => {
      const bytes = Uint8Array.from([0x23, 0x00, 0xff]);

      expect(
        await api.documents.put(session, {
          hash: hashOf(bytes),
          kind: "markdown",
          bytes,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "not-text" });
    });

    it("keeps the bytes of a PDF, which need not be text, and gives them back as a PDF", async () => {
      const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);

      const put = await api.documents.put(session, {
        hash: hashOf(pdf),
        kind: "pdf",
        bytes: pdf,
      });
      await api.pushMutations(session, {
        clientId: CLIENT_ID,
        mutations: [
          taskSave(1),
          documentSave(2, {
            bytes: pdf,
            path: ".verdikt/tasks/fix-login/spec.pdf",
          }),
        ],
      });

      expect(put).toEqual({ ok: true, value: null });
      expect(await api.documents.read(session, DOCUMENT_ID)).toEqual({
        ok: true,
        value: { kind: "pdf", bytes: pdf },
      });
    });

    it("pulls the row of a PDF, which the server holds back from an app of before the document kinds", async () => {
      const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xfe]);
      await api.documents.put(session, {
        hash: hashOf(pdf),
        kind: "pdf",
        bytes: pdf,
      });
      await api.pushMutations(session, {
        clientId: CLIENT_ID,
        mutations: [
          taskSave(1),
          documentSave(2, {
            bytes: pdf,
            path: ".verdikt/tasks/fix-login/spec.pdf",
          }),
        ],
      });

      expect(
        await api.pullChanges(session, { after: 0, limit: 10 }),
      ).toMatchObject({
        ok: true,
        value: {
          changes: [
            { seq: 1, table: "task" },
            {
              seq: 2,
              table: "document",
              row: { path: ".verdikt/tasks/fix-login/spec.pdf" },
            },
          ],
        },
      });
    });

    it("refuses a kind the server does not keep, and a document larger than it keeps", async () => {
      const archive = Uint8Array.from([0x50, 0x4b, 0x03, 0x04]);
      const large = new Uint8Array(25 * 1024 * 1024 + 1);

      expect(
        await api.documents.put(session, {
          hash: hashOf(archive),
          kind: "other-file",
          bytes: archive,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "kind-not-kept" });
      expect(
        await api.documents.put(session, {
          hash: hashOf(large),
          kind: "image",
          bytes: large,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "too-large" });
    });

    it("refuses a saved row whose content never came", async () => {
      const pushed = await api.pushMutations(session, {
        clientId: CLIENT_ID,
        mutations: [taskSave(1), documentSave(2, { bytes: PLAN })],
      });

      expect(pushed).toEqual({
        ok: true,
        value: {
          kind: "pushed",
          lastMutationId: 2,
          reached: expect.any(Number),
          results: [
            { id: 1, outcome: "applied", code: null },
            { id: 2, outcome: "refused", code: "SYNC.BLOB_NOT_FOUND" },
          ],
        },
      });
    });

    it("says a document it does not know is gone", async () => {
      expect(await api.documents.read(session, DOCUMENT_ID)).toEqual({
        ok: false,
        failure: "refused",
        reason: "document-gone",
      });
      expect(await api.documents.list(session, TASK_ID)).toEqual({
        ok: true,
        value: [],
      });
    });

    it("refuses a session it does not know", async () => {
      const stranger = { origin: session.origin, token: "unknown" };

      expect(
        await api.documents.put(stranger, {
          hash: hashOf(PLAN),
          kind: "markdown",
          bytes: PLAN,
        }),
      ).toEqual({ ok: false, failure: "unauthorized" });
      expect(await api.documents.list(stranger, TASK_ID)).toEqual({
        ok: false,
        failure: "unauthorized",
      });
    });
  },
);
