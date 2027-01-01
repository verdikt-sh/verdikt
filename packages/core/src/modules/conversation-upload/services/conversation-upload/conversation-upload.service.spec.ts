import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import type {
  ConversationChunkUpload,
  PutConversationChunkRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerOtherMemberException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import {
  bootUploads,
  bytesOf,
  cipherLockedOn,
  MIB,
  REKEYED_CIPHER,
  UPLOAD_CONVERSATION,
  UPLOAD_FILE,
  UPLOAD_SESSION,
  UPLOAD_TASK,
  type UploadBed,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import { recordConversation } from "@repo/core/test-utils/flow-testing";
import {
  heldSending,
  ruleSending,
  backWithRulesUnread,
} from "@repo/core/test-utils/sending-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PLANTED = "xoxb-planted-upload-secret-7730";

const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-000000000002";

const UNREACHABLE = { ok: false, failure: "unreachable" } as const;

const DAY_MS = 24 * 60 * 60 * 1000;

const OTHER_FILE = "/conversations/5c2a7d2f.jsonl";

const OTHER_CONVERSATION = "5c2a7d2f-3d5e-4f60-9bac-1d2e3f4a5b6c";

const THIRD_FILE = "/conversations/6d3b8e3a.jsonl";

const THIRD_CONVERSATION = "6d3b8e3a-4e6f-4071-8cbd-2e3f4a5b6c7d";

function pastTaskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-0000000001${String(index).padStart(2, "0")}`;
}

function refused(reason: PutConversationChunkRefusal) {
  return { ok: false, failure: "refused", reason } as const;
}

function rangeOf({ seq, start, gzip, copyId }: ConversationChunkUpload) {
  return { copyId, seq, start, length: gunzipSync(gzip).length };
}

async function uploadIn(bed: UploadBed, orgId: string): Promise<void> {
  const at = bed.clock.now();
  await bed.repository.save(
    ConversationUploadAggregate.follow({
      id: uuidV7(at),
      owner: { orgId, owner: "m2" },
      kept: {
        conversationId: THIRD_CONVERSATION,
        sessionId: UPLOAD_SESSION,
        taskId: UPLOAD_TASK,
        file: THIRD_FILE,
      },
      copyId: uuidV7(at),
      at,
    }),
  );
}

async function orgIdsOf(bed: UploadBed): Promise<string[]> {
  return (await bed.rows()).map(({ orgId }) => orgId);
}

function writtenAt(at: Date, text: string): Uint8Array {
  return Buffer.from(
    `${JSON.stringify({ timestamp: at.toISOString(), text })}\n`,
  );
}

describe("ConversationUploadService", () => {
  let directory: string;
  let beds: UploadBed[];

  async function boot(
    options: Partial<Parameters<typeof bootUploads>[0]> = {},
  ): Promise<UploadBed> {
    const bed = await bootUploads({ directory, ...options });
    beds.push(bed);
    return bed;
  }

  async function connected(): Promise<UploadBed> {
    const bed = await boot();
    await bed.connect();
    return bed;
  }

  async function followed(size: number): Promise<UploadBed> {
    const bed = await connected();
    bed.files.write(UPLOAD_FILE, bytesOf(size));
    await bed.kept();
    expect(bed.api.chunks).toHaveLength(1);
    return bed;
  }

  async function startedAgain(bed: UploadBed): Promise<UploadBed> {
    await bed.module.close();
    beds.splice(beds.indexOf(bed), 1);
    const restarted = await boot({ api: bed.api, files: bed.files });
    await restarted.server.check(CONNECTED_ORGANISATION_ID);
    await restarted.settle();
    return restarted;
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-conversation-upload-"));
    beds = [];
    await writeUploadScript(directory);
  });

  afterEach(async () => {
    await Promise.all(beds.map(({ module }) => module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  describe("what the organisation and the member decided", () => {
    const orgId = CONNECTED_ORGANISATION_ID;
    const never = { conversations: "never" } as const;

    async function past(
      bed: UploadBed,
      { count, size }: { count: number; size: number },
    ): Promise<string[]> {
      const files: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const file = `/conversations/past-${String(index)}.jsonl`;
        await bed.task(pastTaskId(index), orgId);
        await bed.converse({ taskId: pastTaskId(index), file });
        bed.files.write(file, bytesOf(size, index));
        files.push(file);
      }
      return files;
    }

    async function toThePast(bed: UploadBed): Promise<void> {
      const storage = bed.module.get(DeviceStorageService);
      await vi.waitFor(
        async () => {
          bed.clock.advance(2000);
          await bed.settle();
          expect(await storage.pastOwed(orgId, "conversations")).toBeNull();
        },
        { timeout: 10_000 },
      );
    }

    it.each([
      { held: "turned off", ruled: { rules: never } },
      { held: "full", ruled: { full: ["conversations"] } },
    ] as const)(
      "stops between two chunks once conversations are $held, and goes on from there later",
      async ({ ruled }) => {
        const bed = await connected();
        bed.files.write(UPLOAD_FILE, bytesOf(2.5 * MIB));
        const letGo = bed.api.holdChunk();
        const sending = bed.kept();
        await vi.waitFor(() => {
          expect(bed.api.chunks).toHaveLength(1);
        });
        await ruleSending(bed.module, { orgId, ...ruled });
        letGo();
        await sending;
        await bed.settle();
        expect(bed.api.chunks).toHaveLength(1);

        await ruleSending(bed.module, { orgId });
        await bed.settle();
        expect(bed.api.chunks.map(({ start }) => start)).toEqual([
          0,
          MIB,
          2 * MIB,
        ]);
        await toThePast(bed);
        expect(bed.api.chunks).toHaveLength(3);
      },
    );

    it("records what is kept while they are off, and sends nothing of it", async () => {
      const bed = await connected();
      await ruleSending(bed.module, { orgId, rules: never });
      bed.files.write(UPLOAD_FILE, bytesOf(100));

      await bed.kept();
      expect(bed.api.chunks).toHaveLength(0);
      expect(await bed.rows()).toMatchObject([{ offset: 0 }]);
    });

    it("sends the past once they are turned on, whatever its age, and each chunk once", async () => {
      const bed = await connected();
      const files = await past(bed, { count: 3, size: 100 });
      await ruleSending(bed.module, { orgId, rules: never });
      bed.clock.advance(60 * DAY_MS);
      await bed.settle();
      expect(bed.api.chunks).toHaveLength(0);

      await ruleSending(bed.module, { orgId });
      await toThePast(bed);

      expect(bed.api.chunks).toHaveLength(files.length);
      await ruleSending(bed.module, { orgId, rules: never });
      await ruleSending(bed.module, { orgId });
      await toThePast(bed);
      expect(bed.api.chunks).toHaveLength(files.length);
    });

    it("sends the past a few chunks at a time, and what is kept meanwhile first", async () => {
      const bed = await connected();
      await past(bed, { count: 2, size: 6 * MIB });
      await ruleSending(bed.module, { orgId, rules: never });
      await ruleSending(bed.module, { orgId });
      await bed.settle();
      await vi.waitFor(() => {
        expect(bed.api.chunks.length).toBeGreaterThanOrEqual(4);
      });
      const before = bed.api.chunks.length;
      bed.files.write(UPLOAD_FILE, bytesOf(50));

      await bed.kept();

      expect(bed.api.chunks[before]?.conversationId).toBe(UPLOAD_CONVERSATION);
      expect(bed.api.chunks.length - before).toBeLessThanOrEqual(5);
      await toThePast(bed);
      expect(bed.api.chunks).toHaveLength(13);
    });

    it("starts no second copy from a kept copy shorter than what the server has", async () => {
      const bed = await connected();
      const [file = ""] = await past(bed, { count: 1, size: 100 });
      await ruleSending(bed.module, { orgId, rules: never });
      await ruleSending(bed.module, { orgId });
      await toThePast(bed);
      expect(bed.api.chunks).toHaveLength(1);
      await bed.files.remove(file);
      vi.spyOn(
        bed.module.get(SessionService).conversationHistory(),
        "unpackKept",
      ).mockImplementation((_sessionId, to) => {
        bed.files.write(to.file, bytesOf(60));
        return Promise.resolve(true);
      });

      await ruleSending(bed.module, { orgId, rules: never });
      await ruleSending(bed.module, { orgId });
      await toThePast(bed);

      expect(bed.api.chunks).toHaveLength(1);
      expect(await bed.rows()).toMatchObject([{ file, offset: 100 }]);
    });

    it("tries again at a later round a past conversation it could not read", async () => {
      const bed = await connected();
      const [file = ""] = await past(bed, { count: 1, size: 100 });
      await ruleSending(bed.module, { orgId, rules: never });
      const size = bed.files.size.bind(bed.files);
      let broken = true;
      vi.spyOn(bed.files, "size").mockImplementation((path) =>
        broken && path === file
          ? Promise.reject(new Error("EIO: i/o error, stat"))
          : size(path),
      );

      await ruleSending(bed.module, { orgId });
      await bed.settle();
      expect(bed.api.chunks).toHaveLength(0);
      broken = false;
      await toThePast(bed);

      expect(bed.api.chunks).toHaveLength(1);
    });

    it("sends from the copy kept here the past whose file the agent deleted, then removes what it unpacked", async () => {
      const bed = await connected();
      const [file = ""] = await past(bed, { count: 1, size: 100 });
      await bed.files.remove(file);
      const unpacked: string[] = [];
      vi.spyOn(
        bed.module.get(SessionService).conversationHistory(),
        "unpackKept",
      ).mockImplementation((_sessionId, to) => {
        unpacked.push(to.file);
        bed.files.write(to.file, bytesOf(100));
        return Promise.resolve(true);
      });
      await ruleSending(bed.module, { orgId, rules: never });

      await ruleSending(bed.module, { orgId });
      await toThePast(bed);

      expect(bed.api.chunks).toHaveLength(1);
      expect(unpacked).toHaveLength(1);
      expect(await bed.files.size(unpacked[0] ?? "")).toBeNull();
      expect(await bed.rows()).toMatchObject([{ file, offset: 100 }]);
    });

    it("goes on with the past after a restart", async () => {
      const bed = await connected();
      await past(bed, { count: 2, size: 6 * MIB });
      await ruleSending(bed.module, { orgId, rules: never });
      await ruleSending(bed.module, { orgId });
      await bed.settle();

      const restarted = await startedAgain(bed);
      await toThePast(restarted);

      const ranges = restarted.api.chunks.map(
        ({ copyId, seq }) => `${copyId} ${String(seq)}`,
      );
      expect(new Set(ranges).size).toBe(12);
    });

    it("counts what waits for room", async () => {
      const bed = await connected();
      await ruleSending(bed.module, { orgId, full: ["conversations"] });
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();

      await expect(
        heldSending(bed.module, { orgId, kind: "conversations" }),
      ).resolves.toEqual({ count: 1, bytes: 100 });
    });
  });

  describe("sending a kept conversation", () => {
    it("sends a file of 2.5 MiB as three chunks in order, one at a time", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(2.5 * MIB));

      await bed.kept();

      const copyId = bed.api.chunks[0]?.copyId;
      expect(bed.api.chunks.map(rangeOf)).toEqual([
        { copyId, seq: 0, start: 0, length: MIB },
        { copyId, seq: 1, start: MIB, length: MIB },
        { copyId, seq: 2, start: 2 * MIB, length: 0.5 * MIB },
      ]);
      expect(bed.api.mostInFlight).toBe(1);
      expect(await bed.rows()).toMatchObject([
        { offset: 2.5 * MIB, nextSeq: 3, pendingEnd: null, state: "following" },
      ]);
    });

    it("masks a flow secret, and its base64 and URL forms, in the conversation it sends, even across two chunks", async () => {
      const bed = await connected();
      const set = await bed.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: PLANTED,
        flows: null,
        tools: [],
      });
      expect(set).toEqual({ state: "set" });
      const forms = [
        PLANTED,
        Buffer.from(PLANTED).toString("base64"),
        encodeURIComponent(`${PLANTED}&`).slice(0, -3),
      ];
      const line = Buffer.from(
        `{"tool":"echo ${forms[0]} ${forms[1]} ?t=${encodeURIComponent(`${PLANTED}/x`)}"}\n`,
      );
      const across = Buffer.from(PLANTED);
      const half = Math.floor(across.length / 2);
      const file = Buffer.concat([
        line,
        Buffer.alloc(MIB - line.length - half, 0x20),
        across,
        Buffer.from("\n"),
      ]);
      bed.files.write(UPLOAD_FILE, file);

      await bed.kept();

      const sent = bed.api.chunks.map(({ gzip }) => gunzipSync(gzip));
      expect(sent.map((chunk) => chunk.length)).toEqual([
        MIB,
        file.length - MIB,
      ]);
      const whole = Buffer.concat(sent).toString("utf8");
      const found = [
        ...forms,
        encodeURIComponent(PLANTED),
        PLANTED.slice(0, half),
        PLANTED.slice(half),
      ].filter((form) => whole.includes(form));
      expect(found).toEqual([]);
      expect(await bed.rows()).toMatchObject([
        { offset: file.length, state: "following" },
      ]);
    });

    it("masks the value a flow secret had before it was replaced", async () => {
      const bed = await connected();
      const secrets = bed.module.get(FlowSecretService);
      const replaced = `${PLANTED}-before`;
      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: replaced,
        flows: null,
        tools: [],
      });
      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: PLANTED,
        flows: null,
        tools: [],
      });
      bed.files.write(
        UPLOAD_FILE,
        Buffer.from(`{"tool":"echo ${replaced} ${PLANTED}"}\n`),
      );

      await bed.kept();

      const whole = Buffer.concat(
        bed.api.chunks.map(({ gzip }) => gunzipSync(gzip)),
      ).toString("utf8");
      expect(whole).not.toContain(PLANTED);
      expect(whole).not.toContain(PLANTED.slice(0, 12));
      expect(bed.api.chunks).toHaveLength(1);
    });

    it("sends nothing while the flow secrets cannot be read, and keeps the conversation due", async () => {
      const first = await connected();
      await first.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: PLANTED,
        flows: null,
        tools: [],
      });
      await first.module.close();
      beds = beds.filter((bed) => bed !== first);
      const bed = await boot({ cipher: cipherLockedOn(PLANTED) });
      await bed.connect();
      bed.files.write(UPLOAD_FILE, Buffer.from(`{"tool":"echo ${PLANTED}"}\n`));

      await bed.kept();

      expect(bed.api.chunks).toEqual([]);
      expect(await bed.rows()).toMatchObject([
        { offset: 0, state: "following" },
      ]);
    });

    describe("once a new secret shelf replaced a lost one", () => {
      const NEW_SHELF = "SLACK_BOT_TOKEN";

      async function withoutShelf(): Promise<UploadBed> {
        const first = await connected();
        await first.module.get(FlowSecretService).set({
          name: NEW_SHELF,
          value: PLANTED,
          flows: null,
          tools: [],
        });
        await first.module.close();
        beds = beds.filter((bed) => bed !== first);
        const bed = await boot({ cipher: REKEYED_CIPHER });
        await bed.connect();
        return bed;
      }

      async function enteredAgain(bed: UploadBed): Promise<void> {
        bed.clock.advance(1000);
        await expect(
          bed.module.get(FlowSecretService).set({
            name: NEW_SHELF,
            value: `${PLANTED}-new`,
            flows: null,
            tools: [],
          }),
        ).resolves.toEqual({ state: "set" });
        bed.clock.advance(1000);
      }

      it("never sends the conversation it held meanwhile, nor what is added to it later", async () => {
        const bed = await withoutShelf();
        const file = "/conversations/held.jsonl";
        const conversationId = await bed.converse({
          taskId: UPLOAD_TASK,
          file,
        });
        bed.files.write(file, writtenAt(bed.clock.now(), PLANTED));
        await bed.kept(file, conversationId);
        expect(bed.api.chunks).toEqual([]);

        await enteredAgain(bed);
        await bed.settle();
        bed.files.append(file, writtenAt(bed.clock.now(), "later"));
        await bed.kept(file, conversationId);

        expect(bed.api.chunks).toEqual([]);
        expect(await bed.rows()).toMatchObject([
          { state: "refused", refusal: "secrets-lost", offset: 0 },
        ]);
      });

      it("never sends a conversation that goes on from one begun before, though first kept after", async () => {
        const bed = await withoutShelf();
        const file = "/conversations/fork.jsonl";
        const before = bed.clock.now();
        await enteredAgain(bed);
        const taskId = "0190a3c2-7b1e-7c00-8000-0000000000d2";
        await bed.task(taskId, CONNECTED_ORGANISATION_ID);
        const conversationId = await bed.converse({ taskId, file });
        bed.files.write(file, writtenAt(before, PLANTED));

        await bed.keptOn({ taskId, file, conversationId });

        expect(bed.api.chunks).toEqual([]);
        expect(await bed.rows()).toMatchObject([{ state: "refused" }]);
      });

      it("holds a conversation whose file does not say yet when it began, then sends it", async () => {
        const bed = await withoutShelf();
        await enteredAgain(bed);
        const taskId = "0190a3c2-7b1e-7c00-8000-0000000000d2";
        await bed.task(taskId, CONNECTED_ORGANISATION_ID);
        const file = "/conversations/undated.jsonl";
        const conversationId = await bed.converse({ taskId, file });
        bed.files.write(file, Buffer.from('{"type":"summary"}\n'));
        await bed.keptOn({ taskId, file, conversationId });
        expect(bed.api.chunks).toEqual([]);

        bed.files.append(file, writtenAt(bed.clock.now(), "hello"));
        await bed.keptOn({ taskId, file, conversationId });

        expect(bed.api.chunks.map(({ start }) => start)).toEqual([0, 19]);
      });

      it("sends a conversation begun after", async () => {
        const bed = await withoutShelf();
        await enteredAgain(bed);
        const taskId = "0190a3c2-7b1e-7c00-8000-0000000000d2";
        await bed.task(taskId, CONNECTED_ORGANISATION_ID);
        const file = "/conversations/new.jsonl";
        const conversationId = await bed.converse({ taskId, file });
        bed.files.write(file, writtenAt(bed.clock.now(), "hello"));

        await bed.keptOn({ taskId, file, conversationId });

        expect(bed.api.chunks).toHaveLength(1);
      });
    });

    it("sends the first conversation kept right after connecting, without waiting for a check", async () => {
      const bed = await boot();
      await bed.server.connect({
        server: "https://verdikt.northwind.dev",
        email: "alex@northwind.dev",
        password: "correct-horse",
      });
      await bed.task(UPLOAD_TASK, CONNECTED_ORGANISATION_ID);
      bed.files.write(UPLOAD_FILE, bytesOf(100));

      await bed.kept();

      expect(bed.api.chunks.map(rangeOf)).toMatchObject([
        { seq: 0, start: 0, length: 100 },
      ]);
    });

    it("sends only what a growing file added since the last event", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      bed.files.append(UPLOAD_FILE, bytesOf(50, 7));

      await bed.kept();

      const copyId = bed.api.chunks[0]?.copyId;
      expect(bed.api.chunks.map(rangeOf)).toEqual([
        { copyId, seq: 0, start: 0, length: 100 },
        { copyId, seq: 1, start: 100, length: 50 },
      ]);
    });

    it("starts a new copy from the start when the file got shorter", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      bed.files.write(UPLOAD_FILE, bytesOf(50));

      await bed.kept();

      const [first, second] = bed.api.chunks;
      expect(second?.copyId).not.toBe(first?.copyId);
      expect(second && rangeOf(second)).toMatchObject({
        seq: 0,
        start: 0,
        length: 50,
      });
    });

    it("starts a new copy when the file was rewritten to the same size", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      bed.files.write(UPLOAD_FILE, bytesOf(100, 3));

      await bed.kept();

      const [first, second] = bed.api.chunks;
      expect(second?.copyId).not.toBe(first?.copyId);
      expect(second && rangeOf(second)).toMatchObject({
        seq: 0,
        start: 0,
        length: 100,
      });
    });

    it("sends nothing, logs no error and records the upload as missing when the file is gone", async () => {
      const bed = await connected();

      await bed.kept();

      expect(bed.api.chunks).toEqual([]);
      expect(bed.logger.messages("error")).toEqual([]);
      expect(await bed.rows()).toMatchObject([{ state: "missing" }]);
    });

    it("follows a missing conversation again once it is kept with its file back", async () => {
      const bed = await connected();
      await bed.kept();
      bed.files.write(UPLOAD_FILE, bytesOf(100));

      await bed.kept();

      expect(bed.api.chunks.map(rangeOf)).toMatchObject([
        { seq: 0, start: 0, length: 100 },
      ]);
      expect(await bed.rows()).toMatchObject([
        { state: "following", offset: 100 },
      ]);
    });

    it("runs one more round, not two, for two events that arrive during a send", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      const release = bed.api.holdChunk();
      const first = bed.kept();
      await vi.waitFor(() => expect(bed.api.chunks).toHaveLength(1));
      const rounds = vi.spyOn(bed.server, "connections");

      const more = [bed.kept(), bed.kept()];
      release();
      await Promise.all([first, ...more]);

      expect(rounds).toHaveBeenCalledTimes(1);
      expect(bed.api.chunks).toHaveLength(1);
    });
  });

  describe("keeping one conversation from holding up the others", () => {
    it("goes on with the next conversation when a file cannot be read, and leaves that one for this launch", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(100));
      bed.files.refuse(UPLOAD_FILE, new Error("EACCES: permission denied"));
      await bed.kept();

      await bed.kept(OTHER_FILE, OTHER_CONVERSATION);
      const sizes = bed.files.sizes;
      await bed.settle();

      expect(bed.api.chunks.map(rangeOf)).toMatchObject([
        { seq: 0, start: 0, length: 100 },
      ]);
      expect(bed.api.chunks[0]?.conversationId).toBe(OTHER_CONVERSATION);
      expect(bed.logger.messages("warn")).toEqual([
        "a conversation could not be uploaded",
      ]);
      expect(bed.logger.messages("error")).toEqual([]);
      expect(bed.files.sizes).toBe(sizes);
    });

    it("keeps the other conversations kept in the same round when one cannot be recorded", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(100));
      bed.files.write(THIRD_FILE, bytesOf(100));
      const save = bed.repository.save.bind(bed.repository);
      vi.spyOn(bed.repository, "save").mockImplementation((saved) =>
        [saved]
          .flat()
          .some(({ conversationId }) => conversationId === OTHER_CONVERSATION)
          ? Promise.reject(new Error("SQLITE_FULL"))
          : save(saved),
      );
      const release = bed.api.holdChunk();
      const first = bed.kept();
      await vi.waitFor(() => expect(bed.api.chunks).toHaveLength(1));

      const more = [
        bed.kept(OTHER_FILE, OTHER_CONVERSATION),
        bed.kept(THIRD_FILE, THIRD_CONVERSATION),
      ];
      release();
      await Promise.all([first, ...more]);

      expect(
        bed.api.chunks.map(({ conversationId }) => conversationId),
      ).toEqual([UPLOAD_CONVERSATION, THIRD_CONVERSATION]);
      expect(bed.logger.messages("warn")).toEqual([
        "a kept conversation could not be recorded",
      ]);
    });

    it("goes on with the next conversation when sending one fails for a reason of its own", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(100));
      const { conversationUploads } = bed.api;
      const put = conversationUploads.putChunk.bind(conversationUploads);
      vi.spyOn(conversationUploads, "putChunk").mockImplementation(
        (session, chunk) =>
          chunk.conversationId === UPLOAD_CONVERSATION
            ? Promise.reject(new TypeError("not a chunk"))
            : put(session, chunk),
      );
      await bed.kept();

      await bed.kept(OTHER_FILE, OTHER_CONVERSATION);

      expect(
        bed.api.chunks.map(({ conversationId }) => conversationId),
      ).toEqual([OTHER_CONVERSATION]);
      expect(bed.logger.messages("warn")).toEqual([
        "a conversation could not be uploaded",
      ]);
      expect(bed.logger.messages("info")).not.toContain(
        "a conversation upload waits for the server",
      );
    });

    it("stops the round with no further call when the server ends the session", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(100));
      bed.files.write(THIRD_FILE, bytesOf(100));
      bed.api.answers.set(1, { ok: false, failure: "unauthorized" });
      const release = bed.api.holdChunk();
      const first = bed.kept(OTHER_FILE, OTHER_CONVERSATION);
      await vi.waitFor(() => expect(bed.api.chunks).toHaveLength(1));
      const more = [bed.kept(), bed.kept(THIRD_FILE, THIRD_CONVERSATION)];
      release();

      await Promise.all([first, ...more]);

      expect(
        bed.api.chunks.map(({ conversationId }) => conversationId),
      ).toEqual([OTHER_CONVERSATION, UPLOAD_CONVERSATION]);
      expect(bed.logger.messages("warn")).toEqual([]);
      expect(bed.logger.messages("error")).toEqual([]);
    });

    it("does not spin on a file that reads shorter than its size", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.readShort(UPLOAD_FILE);

      await bed.kept();

      expect(bed.api.chunks).toEqual([]);
    });
  });

  describe("resuming", () => {
    it("stops when the server is out of reach, and sends the same range again at the next check", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(1.5 * MIB));
      bed.api.answers.set(1, UNREACHABLE);
      await bed.kept();
      expect(bed.api.chunks).toHaveLength(2);
      bed.files.append(UPLOAD_FILE, bytesOf(0.5 * MIB));

      await bed.server.check(CONNECTED_ORGANISATION_ID);
      await bed.settle();

      const [, lost, again, rest] = bed.api.chunks;
      expect(again).toEqual(lost);
      expect(rest && rangeOf(rest)).toMatchObject({
        seq: 2,
        start: 1.5 * MIB,
        length: 0.5 * MIB,
      });
    });

    it("takes back the uploads still followed once per member, leaving those untouched for 30 days", async () => {
      const bed = await connected();
      beds.splice(beds.indexOf(bed), 1);
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(100));
      bed.api.answers.set(0, UNREACHABLE);
      await bed.kept();
      bed.clock.advance(2 * DAY_MS);
      await bed.kept(OTHER_FILE, OTHER_CONVERSATION);
      await bed.module.close();

      const restarted = await boot({ api: bed.api, files: bed.files });
      restarted.clock.advance(31 * DAY_MS);
      await restarted.server.check(CONNECTED_ORGANISATION_ID);
      await restarted.settle();
      const sizes = restarted.files.sizes;
      await restarted.settle();

      expect(
        bed.api.chunks.map(({ conversationId }) => conversationId),
      ).toEqual([UPLOAD_CONVERSATION, OTHER_CONVERSATION]);
      expect(restarted.files.sizes).toBe(sizes);
    });

    it("sends the same range again after the app restarts in the middle", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(1.5 * MIB));
      bed.api.answers.set(1, UNREACHABLE);
      await bed.kept();
      await bed.module.close();
      beds.splice(beds.indexOf(bed), 1);
      bed.files.append(UPLOAD_FILE, bytesOf(0.5 * MIB));

      const restarted = await boot({ api: bed.api, files: bed.files });
      await restarted.server.check(CONNECTED_ORGANISATION_ID);
      await restarted.uploads.handle(
        new ServerCheckedEvent(CONNECTED_ORGANISATION_ID),
      );

      const [, lost, again] = bed.api.chunks;
      expect(again).toEqual(lost);
      expect(await restarted.rows()).toMatchObject([
        { offset: 2 * MIB, nextSeq: 3, state: "following" },
      ]);
    });
  });

  describe("sending each conversation to its task's organisation", () => {
    const CONTOSO_TASK = "0190a3c2-7b1e-7c00-8000-0000000000d2";
    const PERSONAL_TASK = "0190a3c2-7b1e-7c00-8000-0000000000d3";
    const CONTOSO_SERVER = "https://verdikt.contoso.dev";

    it("sends a Contoso task's conversation to Contoso's server only, and a Personal task's to none", async () => {
      const bed = await connected();
      await bed.script({ organisationId: CONTOSO_ID, organisation: "Contoso" });
      await bed.connect("alex@northwind.dev", CONTOSO_SERVER);
      await bed.task(CONTOSO_TASK, CONTOSO_ID);
      await bed.task(PERSONAL_TASK, null);
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(200));
      bed.files.write(THIRD_FILE, bytesOf(300));

      await bed.kept(UPLOAD_FILE, UPLOAD_CONVERSATION);
      await bed.keptOn({
        taskId: CONTOSO_TASK,
        file: OTHER_FILE,
        conversationId: OTHER_CONVERSATION,
      });
      await bed.keptOn({
        taskId: PERSONAL_TASK,
        file: THIRD_FILE,
        conversationId: THIRD_CONVERSATION,
      });

      expect(
        bed.api.chunks.map(({ conversationId }, index) => ({
          conversationId,
          server: bed.api.origins[index],
        })),
      ).toEqual([
        {
          conversationId: UPLOAD_CONVERSATION,
          server: "https://verdikt.northwind.dev",
        },
        { conversationId: OTHER_CONVERSATION, server: CONTOSO_SERVER },
      ]);
      expect(
        (await bed.rows()).map(({ conversationId, orgId }) => ({
          conversationId,
          orgId,
        })),
      ).toEqual(
        expect.arrayContaining([
          {
            conversationId: UPLOAD_CONVERSATION,
            orgId: CONNECTED_ORGANISATION_ID,
          },
          { conversationId: OTHER_CONVERSATION, orgId: CONTOSO_ID },
        ]),
      );
      await expect(bed.rows()).resolves.toHaveLength(2);
    });

    it("sends the conversations of a Personal task once it is moved to Northwind", async () => {
      const bed = await connected();
      await bed.task(PERSONAL_TASK, null);
      bed.files.write(THIRD_FILE, bytesOf(300));
      const conversationId = await bed.converse({
        taskId: PERSONAL_TASK,
        file: THIRD_FILE,
      });
      await bed.keptOn({
        taskId: PERSONAL_TASK,
        file: THIRD_FILE,
        conversationId,
      });
      expect(bed.api.chunks).toEqual([]);

      await bed.move({
        taskId: PERSONAL_TASK,
        orgId: CONNECTED_ORGANISATION_ID,
      });

      await vi.waitFor(() => {
        expect(bed.api.chunks.map(rangeOf)).toEqual([
          expect.objectContaining({ seq: 0, start: 0, length: 300 }),
        ]);
      });
      expect(bed.api.chunks[0]).toMatchObject({
        conversationId,
        taskId: PERSONAL_TASK,
      });
      expect(await bed.rows()).toMatchObject([
        { conversationId, orgId: CONNECTED_ORGANISATION_ID },
      ]);
    });

    it("goes on with Contoso's uploads when Northwind's keep failing", async () => {
      const bed = await boot();
      const findFollowedSince = bed.repository.findFollowedSince.bind(
        bed.repository,
      );
      vi.spyOn(bed.repository, "findFollowedSince").mockImplementation(
        (owner, since) =>
          owner.orgId === CONNECTED_ORGANISATION_ID
            ? Promise.reject(new Error("disk I/O error"))
            : findFollowedSince(owner, since),
      );
      await bed.connect();
      await bed.script({ organisationId: CONTOSO_ID, organisation: "Contoso" });
      await bed.connect("alex@northwind.dev", CONTOSO_SERVER);
      await bed.task(CONTOSO_TASK, CONTOSO_ID);
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write(OTHER_FILE, bytesOf(200));

      await bed.kept(UPLOAD_FILE, UPLOAD_CONVERSATION);
      await bed.keptOn({
        taskId: CONTOSO_TASK,
        file: OTHER_FILE,
        conversationId: OTHER_CONVERSATION,
      });

      expect(
        bed.api.chunks.map(({ conversationId }) => conversationId),
      ).toEqual([OTHER_CONVERSATION]);
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message: "the conversations of an organisation could not be uploaded",
          fields: expect.objectContaining({ orgId: CONNECTED_ORGANISATION_ID }),
        }),
      );
    });
  });

  describe("a task the organisation no longer holds", () => {
    it.each(["flow", "tool"] as const)(
      "forgets the uploads of a %s conversation withdrawn from it, and sends nothing of what its file adds, even after a restart",
      async (kind) => {
        const bed = await followed(100);
        await recordConversation(bed.module, { taskId: UPLOAD_TASK, kind });

        await bed.withdraw(UPLOAD_TASK);
        await vi.waitFor(async () => {
          await expect(bed.rows()).resolves.toEqual([]);
        });
        bed.files.append(UPLOAD_FILE, bytesOf(100));
        await bed.kept();
        const restarted = await startedAgain(bed);
        await restarted.kept();

        expect(bed.api.chunks).toHaveLength(1);
        await expect(restarted.rows()).resolves.toEqual([]);
      },
    );

    it.each(["flow", "tool"] as const)(
      "sends nothing of a %s conversation still to be withdrawn when the host starts",
      async (kind) => {
        const bed = await followed(100);
        await recordConversation(bed.module, { taskId: UPLOAD_TASK, kind });
        bed.files.append(UPLOAD_FILE, bytesOf(100));

        const restarted = await startedAgain(bed);
        await restarted.kept();

        expect(bed.api.chunks).toHaveLength(1);
        await expect(restarted.rows()).resolves.toEqual([]);
      },
    );

    it.each(["flow", "tool"] as const)(
      "stops between two chunks once a %s conversation is withdrawn, and forgets its uploads",
      async (kind) => {
        const bed = await connected();
        bed.files.write(UPLOAD_FILE, bytesOf(2.5 * MIB));
        const release = bed.api.holdChunk();
        const sending = bed.kept();
        await vi.waitFor(() => {
          expect(bed.api.chunks).toHaveLength(1);
        });

        await recordConversation(bed.module, { taskId: UPLOAD_TASK, kind });
        await bed.withdraw(UPLOAD_TASK);
        release();
        await sending;
        await bed.settle();

        expect(bed.api.chunks).toHaveLength(1);
        await expect(bed.rows()).resolves.toEqual([]);
      },
    );

    it("keeps the uploads of a task taken back to Personal, sends nothing more of it, and goes on once it is back in the organisation", async () => {
      const bed = await followed(100);

      await bed.withdraw(UPLOAD_TASK);
      await bed.settle();
      bed.files.append(UPLOAD_FILE, bytesOf(100));
      await bed.kept();

      expect(bed.api.chunks).toHaveLength(1);
      await expect(bed.rows()).resolves.toMatchObject([
        { taskId: UPLOAD_TASK, orgId: CONNECTED_ORGANISATION_ID },
      ]);

      await bed.move({
        taskId: UPLOAD_TASK,
        orgId: CONNECTED_ORGANISATION_ID,
      });
      await bed.kept();

      expect(bed.api.chunks).toHaveLength(2);
    });

    it("stops between two chunks once a task is taken back to Personal, and keeps its uploads", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(2.5 * MIB));
      const release = bed.api.holdChunk();
      const sending = bed.kept();
      await vi.waitFor(() => {
        expect(bed.api.chunks).toHaveLength(1);
      });

      await bed.withdraw(UPLOAD_TASK);
      release();
      await sending;
      await bed.settle();

      expect(bed.api.chunks).toHaveLength(1);
      await expect(bed.rows()).resolves.toMatchObject([
        { taskId: UPLOAD_TASK, orgId: CONNECTED_ORGANISATION_ID },
      ]);
    });
  });

  describe("leaving an organisation", () => {
    it("forgets the uploads of the organisation left, and keeps another organisation's", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      await uploadIn(bed, CONTOSO_ID);

      await bed.uploads.handle(
        new OrganisationLeftEvent(CONNECTED_ORGANISATION_ID),
      );

      await expect(orgIdsOf(bed)).resolves.toEqual([CONTOSO_ID]);
    });

    it("forgets at start the uploads of an organisation it holds no session of", async () => {
      const bed = await connected();
      beds.splice(beds.indexOf(bed), 1);
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      await uploadIn(bed, CONTOSO_ID);
      await bed.module.close();

      const restarted = await boot({ api: bed.api, files: bed.files });

      await vi.waitFor(async () => {
        await expect(orgIdsOf(restarted)).resolves.toEqual([
          CONNECTED_ORGANISATION_ID,
        ]);
      });
    });

    it("keeps the uploads when the app starts while the keychain cannot be read, and goes on once it can", async () => {
      const bed = await connected();
      beds.splice(beds.indexOf(bed), 1);
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.api.answers.set(0, UNREACHABLE);
      await bed.kept();
      await bed.module.close();
      const keychain = vi
        .spyOn(SecretStoreService.prototype, "get")
        .mockResolvedValue({ state: "unreadable" });
      const restarted = await boot({ api: bed.api, files: bed.files });
      await restarted.settle();
      keychain.mockRestore();

      await restarted.server.check(CONNECTED_ORGANISATION_ID);
      await restarted.settle();

      expect(bed.api.chunks).toHaveLength(2);
      expect(bed.api.chunks[1]).toEqual(bed.api.chunks[0]);
    });
  });

  it("keeps at start the uploads of an organisation whose session the keychain cannot read beside one it is signed in to", async () => {
    const bed = await connected();
    await uploadIn(bed, CONTOSO_ID);
    await bed.module.close();
    beds.splice(beds.indexOf(bed), 1);
    const unreadable = vi
      .spyOn(ServerService.prototype, "hasUnreadableSession")
      .mockResolvedValue(true);

    const restarted = await boot({ api: bed.api, files: bed.files });
    await restarted.settle();

    await expect(orgIdsOf(restarted)).resolves.toEqual([CONTOSO_ID]);
    unreadable.mockRestore();
  });

  describe("stopping the app", () => {
    it("lets the chunk in flight be recorded before the database closes", async () => {
      const bed = await connected();
      beds.splice(beds.indexOf(bed), 1);
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      const release = bed.api.holdChunk();
      const sending = bed.kept();
      await vi.waitFor(() => expect(bed.api.chunks).toHaveLength(1));

      setTimeout(release, 20);
      await bed.module.close();
      await sending;

      expect(bed.logger.messages("error")).toEqual([]);
      expect(bed.logger.messages("warn")).toEqual([]);
    });
  });

  describe("taking the server's refusals", () => {
    it("starts one new copy on a conflict, and gives up on a second one", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.api.answers.set(0, refused("conflict"));
      bed.api.answers.set(1, refused("conflict"));

      await bed.kept();

      const [first, second] = bed.api.chunks;
      expect(bed.api.chunks).toHaveLength(2);
      expect(second?.copyId).not.toBe(first?.copyId);
      expect(await bed.rows()).toMatchObject([
        { state: "refused", refusal: "conflict" },
      ]);
    });

    it("sends the new copy once a conflict clears", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.api.answers.set(0, refused("conflict"));

      await bed.kept();

      expect(await bed.rows()).toMatchObject([
        { offset: 100, nextSeq: 1, state: "following" },
      ]);
    });

    it("refuses the conversation on a hash mismatch and sends nothing more of it", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.api.answers.set(0, refused("hash-mismatch"));
      await bed.kept();
      bed.files.append(UPLOAD_FILE, bytesOf(50));

      await bed.kept();

      expect(bed.api.chunks).toHaveLength(1);
      expect(await bed.rows()).toMatchObject([
        { state: "refused", refusal: "hash-mismatch" },
      ]);
    });

    it("marks a file over 256 MiB too large without sending it", async () => {
      const bed = await connected();
      bed.files.pretend(UPLOAD_FILE, 256 * MIB + 1);

      await bed.kept();

      expect(bed.api.chunks).toEqual([]);
      expect(await bed.rows()).toMatchObject([{ state: "too-large" }]);
    });

    it("sends nothing more once the store is full, until the server is checked again", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.files.write("/conversations/other.jsonl", bytesOf(100));
      bed.api.answers.set(0, refused("store-full"));
      await bed.kept();

      await bed.kept("/conversations/other.jsonl", "conversation-2");

      expect(bed.api.chunks).toHaveLength(1);
      expect(bed.logger.messages("warn")).toEqual([
        "the server keeps no more conversations until it is checked again",
      ]);

      await bed.uploads.handle(
        new ServerCheckedEvent("0190a3c2-7b1e-7c00-8000-0000000000ff"),
      );
      expect(bed.api.chunks).toHaveLength(1);

      await bed.server.check(CONNECTED_ORGANISATION_ID);
      await bed.settle();

      expect(bed.api.chunks).toHaveLength(3);
    });
  });

  describe("staying quiet", () => {
    it("makes no call when the server is checked or changes and nothing is left to send", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      const calls = bed.api.calls.length;
      const chunks = bed.api.chunks.length;
      const sizes = bed.files.sizes;

      await bed.uploads.handle(
        new ServerCheckedEvent(CONNECTED_ORGANISATION_ID),
      );
      await bed.uploads.handle(
        new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true),
      );

      expect(bed.api.calls).toHaveLength(calls);
      expect(bed.api.chunks).toHaveLength(chunks);
      expect(bed.files.sizes).toBe(sizes);
    });

    it("keeps no row and sends nothing without a server", async () => {
      const bed = await boot();
      bed.files.write(UPLOAD_FILE, bytesOf(100));

      await bed.kept();

      expect(await bed.rows()).toEqual([]);
      expect(bed.api.chunks).toEqual([]);
    });

    it("sends nothing to a server that does not offer conversations", async () => {
      await writeUploadScript(directory, { features: [] });
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));

      await bed.kept();

      expect(bed.api.chunks).toEqual([]);
    });

    it("sends nothing to an incompatible server", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await bed.server.check(CONNECTED_ORGANISATION_ID);

      await bed.kept();

      expect(bed.api.chunks).toEqual([]);
    });

    it("does not send another member's conversations", async () => {
      await writeUploadScript(directory, { features: [] });
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      await bed.server.disconnect(CONNECTED_ORGANISATION_ID);
      await bed.script({});

      await bed.connect("sam@northwind.dev");

      expect(bed.api.chunks).toEqual([]);
    });

    it("sends what waited for a member once they sign in again after another member was refused", async () => {
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      bed.api.answers.set(0, UNREACHABLE);
      await bed.kept();
      await expect(bed.connect("sam@northwind.dev")).rejects.toThrow(
        ServerOtherMemberException,
      );
      expect(bed.api.chunks).toHaveLength(1);

      await bed.connect("alex@northwind.dev");

      expect(bed.api.chunks).toHaveLength(2);
      expect(bed.api.chunks[1]).toEqual(bed.api.chunks[0]);
    });

    it("does not send another organisation's conversations", async () => {
      await writeUploadScript(directory, { features: [] });
      const bed = await connected();
      bed.files.write(UPLOAD_FILE, bytesOf(100));
      await bed.kept();
      await bed.server.disconnect(CONNECTED_ORGANISATION_ID);
      await bed.script({
        organisationId: "0193f5a0-7c1e-7a00-8000-0000000000ff",
      });

      await bed.connect();

      expect(bed.api.chunks).toEqual([]);
    });
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      const bed = await connected();
      const read = await backWithRulesUnread({
        module: bed.module,
        orgId: CONNECTED_ORGANISATION_ID,
        kind: "conversations",
        features: ["conversations"],
        was: "required",
        rule,
        script: (changes) => bed.script(changes),
        meanwhile: async () => {
          bed.files.write(UPLOAD_FILE, bytesOf(100));
          await bed.kept();
        },
      });
      await bed.settle();
      expect(bed.api.chunks).toEqual([]);

      await read();
      await bed.settle();
      expect(bed.api.chunks).toHaveLength(leaves ? 1 : 0);
    },
  );

  it("sends nothing at a restart before the rules are read, when they were refused while the app was closed", async () => {
    const bed = await connected();
    await backWithRulesUnread({
      module: bed.module,
      orgId: CONNECTED_ORGANISATION_ID,
      kind: "conversations",
      features: ["conversations"],
      was: "required",
      rule: "never",
      script: (changes) => bed.script(changes),
      meanwhile: async () => {
        bed.files.write(UPLOAD_FILE, bytesOf(100));
        await bed.kept();
      },
    });
    await bed.module.close();
    beds = beds.filter((open) => open !== bed);
    const again = await boot({ api: bed.api, files: bed.files });
    const storage = again.module.get(DeviceStorageService);
    await expect(
      storage.sends(CONNECTED_ORGANISATION_ID, "conversations"),
    ).resolves.toBe(true);

    await again.server.check(CONNECTED_ORGANISATION_ID);
    await again.settle();

    expect(again.api.chunks).toEqual([]);
  });
});
