import { createHash } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync, gzipSync } from "node:zlib";

import { CoreConversationUploadService } from "@repo/core/modules/conversation-upload/conversation-upload.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import {
  MIB,
  UPLOAD_TASK,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import {
  heldSending,
  ruleSending,
  backWithRulesUnread,
} from "@repo/core/test-utils/sending-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootSideFiles,
  SIDE_FEATURES,
  SIDE_SESSION,
  type SideAnswer,
  type SideFilesBed,
} from "@repo/core/test-utils/side-files-testing";
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const AGENT = "subagents/agent-a1.jsonl";
const OUTPUT = "tool-results/call-1.txt";
const DATABASE = "session/session.sqlite";
const PLANTED = "xoxb-planted-upload-secret-7730";

function hashOf(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

const cutAtSecond: SideAnswer = ({ seq }) =>
  seq === 1 ? { ok: false, failure: "unreachable" } : null;

describe("SideUploadService", () => {
  let directory: string;
  let bed: SideFilesBed;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-side-upload-")),
    );
    await writeUploadScript(directory, { features: SIDE_FEATURES });
    bed = await bootSideFiles(directory);
    await bed.converse();
  });

  afterEach(async () => {
    await bed.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function withSecret(): Promise<void> {
    await expect(
      bed.uploads.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: PLANTED,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set" });
  }

  it("sends each file beside a conversation once the conversation is there, and never again while it stays as it was", async () => {
    await bed.write(AGENT, "a subagent\n");
    await bed.write(OUTPUT, "a large output");

    await bed.kept();
    await bed.kept();

    const copyId = await bed.copyId();
    expect(
      bed.sent.map(({ gzip: _gzip, fileId: _fileId, ...chunk }) => chunk),
    ).toEqual([
      {
        copyId,
        path: AGENT,
        seq: 0,
        start: 0,
        hash: hashOf("a subagent\n"),
        wholeHash: hashOf("a subagent\n"),
      },
      {
        copyId,
        path: OUTPUT,
        seq: 0,
        start: 0,
        hash: hashOf("a large output"),
        wholeHash: hashOf("a large output"),
      },
    ]);
    await expect(bed.states()).resolves.toEqual({
      [AGENT]: "sent",
      [OUTPUT]: "sent",
    });
  });

  it("sends an empty file too", async () => {
    await bed.write(OUTPUT, "");

    await bed.kept();

    expect(bed.sent).toMatchObject([{ path: OUTPUT, wholeHash: hashOf("") }]);
    await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sent" });
  });

  it("sends none while the member or the organisation does not send them, and all of them once they do", async () => {
    await bed.choose(false);
    await bed.write(AGENT, "a subagent\n");
    await bed.kept();
    expect(bed.sent).toEqual([]);

    await bed.choose(true);
    await bed.settle();

    expect(bed.sent.map(({ path }) => path)).toEqual([AGENT]);
  });

  it("sends none to a server that does not keep them", async () => {
    await bed.uploads.script({ features: [CONVERSATIONS_FEATURE] });
    await bed.uploads.server.check(CONNECTED_ORGANISATION_ID);
    await bed.write(AGENT, "a subagent\n");

    await bed.kept();

    expect(bed.sent).toEqual([]);
    expect(bed.uploads.api.chunks).toHaveLength(1);
  });

  it("sends a new version of a file that went on, whole and under a new name", async () => {
    await bed.write(AGENT, "a subagent\n");
    await bed.kept();
    await bed.write(AGENT, "a subagent\nthat went on\n");

    await bed.kept();

    const [first, second] = bed.sent;
    expect(second?.fileId).not.toBe(first?.fileId);
    expect(second).toMatchObject({
      seq: 0,
      start: 0,
      wholeHash: hashOf("a subagent\nthat went on\n"),
    });
  });

  it("sends them again beside a conversation that started a new copy", async () => {
    await bed.write(AGENT, "a subagent\n");
    await bed.kept();
    await bed.converse("{}\n");

    await bed.kept();

    const copies = bed.sent.map(({ copyId }) => copyId);
    expect(copies).toHaveLength(2);
    expect(copies[1]).toBe(await bed.copyId());
    expect(copies[0]).not.toBe(copies[1]);
  });

  it("goes on where the network cut it, without sending again what arrived", async () => {
    const large = Buffer.alloc(2.5 * MIB, "0123456789");
    await bed.write(OUTPUT, large);
    bed.answerWith(cutAtSecond);
    await bed.kept();
    await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sending" });
    bed.answerWith(() => null);
    await bed.uploads.server.check(CONNECTED_ORGANISATION_ID);

    await bed.settle();

    expect(bed.sent.map(({ seq, start }) => [seq, start])).toEqual([
      [0, 0],
      [1, MIB],
      [2, 2 * MIB],
    ]);
    expect(new Set(bed.sent.map(({ fileId }) => fileId)).size).toBe(1);
    expect(bed.sent.at(-1)?.wholeHash).toBe(hashOf(large));
    await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sent" });
  });

  it("starts the file anew when a secret learned since hides what it had sent", async () => {
    await bed.write(
      OUTPUT,
      Buffer.concat([Buffer.from(PLANTED), Buffer.alloc(1.5 * MIB, "a")]),
    );
    bed.answerWith(cutAtSecond);
    await bed.kept();
    bed.answerWith(() => null);
    bed.sent.splice(0);
    await withSecret();
    await bed.uploads.server.check(CONNECTED_ORGANISATION_ID);

    await bed.settle();

    expect(new Set(bed.sent.map(({ seq }) => seq))).toEqual(new Set([0, 1]));
    expect(await bed.contentSent(OUTPUT)).not.toContain(PLANTED);
    await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sent" });
  });

  it("sends the others when the server refuses one", async () => {
    await bed.write(AGENT, "a subagent\n");
    await bed.write(OUTPUT, "a large output");
    bed.answerWith(({ path }) =>
      path === AGENT
        ? { ok: false, failure: "refused", reason: "hash-mismatch" }
        : null,
    );

    await bed.kept();

    await expect(bed.states()).resolves.toEqual({
      [AGENT]: "refused",
      [OUTPUT]: "sent",
    });
  });

  it("goes on with one cut half way, though its agent deleted the conversation", async () => {
    await bed.write(OUTPUT, Buffer.alloc(2.5 * MIB, "0123456789"));
    bed.answerWith(cutAtSecond);
    await bed.kept();
    await bed.uploads.files.remove(bed.file);
    await rm(bed.file);
    await bed.kept();
    bed.answerWith(() => null);
    await bed.uploads.server.check(CONNECTED_ORGANISATION_ID);

    await bed.settle();

    await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sent" });
    await expect(
      bed.uploads.module
        .get(CoreConversationUploadService)
        .readBack(SIDE_SESSION),
    ).resolves.toMatchObject({
      kind: "equal",
      files: [{ path: null }, { path: "tool-results/call-1.txt" }],
    });
  });

  it("tries a refused file once more under a new name, then leaves it", async () => {
    await bed.write(OUTPUT, "a large output");
    const names: string[] = [];
    bed.answerWith(({ fileId }) => {
      names.push(fileId);
      return { ok: false, failure: "refused", reason: "conflict" };
    });

    await bed.kept();
    await bed.kept();

    expect(new Set(names).size).toBe(2);
    expect(names).toHaveLength(2);
    await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "refused" });
  });

  it("sends nothing more once its task went back to Personal", async () => {
    await bed.write(OUTPUT, "a large output");
    await bed.kept();
    await bed.uploads.withdraw(UPLOAD_TASK);
    await bed.write(OUTPUT, "a larger output");

    await bed.kept();
    await bed.settle();

    expect(bed.sent).toHaveLength(1);
  });

  it("forgets them with the organisation it leaves", async () => {
    await bed.write(OUTPUT, "a large output");
    await bed.kept();

    await bed.uploads.uploads.handle(
      new OrganisationLeftEvent(CONNECTED_ORGANISATION_ID),
    );

    await expect(bed.states()).resolves.toEqual({});
  });

  describe("told what to send", () => {
    const orgId = CONNECTED_ORGANISATION_ID;

    it("stops between two chunks once the server has no more room for them, and goes on from there once it has", async () => {
      const large = Buffer.alloc(2.5 * MIB, "0123456789");
      await bed.write(OUTPUT, large);
      bed.answerWith(({ seq }) => {
        if (seq === 1) {
          void ruleSending(bed.uploads.module, { orgId, full: ["side"] });
        }
        return null;
      });
      await bed.kept();
      await bed.settle();
      const before = bed.sent.length;
      expect(before).toBeLessThan(3);
      await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sending" });

      bed.answerWith(() => null);
      await ruleSending(bed.uploads.module, { orgId });
      await bed.toThePast();

      expect(bed.sent.map(({ seq }) => seq)).toEqual([0, 1, 2]);
      await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sent" });
    });

    it("asks a server that answered it is full nothing more until it is checked again", async () => {
      await bed.write(OUTPUT, "a large output");
      let asked = 0;
      bed.answerWith(() => {
        asked += 1;
        return { ok: false, failure: "refused", reason: "store-full" };
      });
      await bed.kept();
      await bed.kept();
      expect(asked).toBe(1);

      bed.answerWith(() => null);
      await bed.uploads.server.check(orgId);
      await bed.settle();

      await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "sent" });
    });

    it("sends those of the conversations already sent once they are turned on, each once", async () => {
      await bed.kept();
      await bed.choose(false);
      await bed.write(AGENT, "a subagent\n");
      await bed.copied();
      await bed.settle();
      expect(bed.sent).toEqual([]);

      await bed.choose(true);
      await bed.toThePast();
      expect(bed.sent.map(({ path }) => path)).toEqual([AGENT]);

      await bed.choose(false);
      await bed.choose(true);
      await bed.toThePast();
      expect(bed.sent).toHaveLength(1);
    });

    it("sends those of the past once the organisation requires them", async () => {
      await bed.kept();
      await bed.choose(false);
      await bed.write(AGENT, "a subagent\n");
      await bed.copied();

      await ruleSending(bed.uploads.module, {
        orgId,
        rules: { side: "required" },
      });
      await bed.toThePast();

      expect(bed.sent.map(({ path }) => path)).toEqual([AGENT]);
    });

    it("sends none once the organisation refuses them, whatever the member chose", async () => {
      await ruleSending(bed.uploads.module, {
        orgId,
        rules: { side: "never" },
      });
      await bed.write(AGENT, "a subagent\n");

      await bed.kept();

      expect(bed.sent).toEqual([]);
    });

    it("says how many wait and their size, and holds the removal of the copy until they are sent", async () => {
      const storage = bed.uploads.module.get(DeviceStorageService);
      const copy = { kind: "conversations", id: SIDE_SESSION } as const;
      await bed.write(AGENT, "a subagent\n");
      await bed.write(OUTPUT, "a large output");
      await bed.copied();
      await ruleSending(bed.uploads.module, { orgId, full: ["side"] });
      await bed.kept();

      await expect(
        heldSending(bed.uploads.module, { orgId, kind: "side" }),
      ).resolves.toEqual({ count: 2, bytes: 25 });
      await expect(storage.removalHeldAmong([copy])).resolves.toEqual([copy]);

      await ruleSending(bed.uploads.module, { orgId });
      await bed.toThePast();

      await expect(storage.removalHeldAmong([copy])).resolves.toEqual([]);
    });
  });

  describe("holding a secret", () => {
    it("masks it in a text file at its length, across two chunks too, and gives the hash of what was sent", async () => {
      await withSecret();
      const text = `${"a".repeat(MIB - 10)}${PLANTED} then ${PLANTED}\n`;
      await bed.write(OUTPUT, text);

      await bed.kept();

      const sent = await bed.contentSent(OUTPUT);
      expect(sent).toHaveLength(text.length);
      expect(sent).toBe(text.replaceAll(PLANTED, "*".repeat(PLANTED.length)));
      expect(bed.sent.at(-1)?.wholeHash).toBe(hashOf(sent));
    });

    it("keeps a database that holds it on this device, and says why", async () => {
      await withSecret();
      await bed.withDatabase("hello", Buffer.from(`echo ${PLANTED}`));

      await bed.kept();

      expect(bed.sent).toEqual([]);
      await expect(bed.states()).resolves.toEqual({
        [DATABASE]: "holds-secret",
      });
    });

    it.each([
      { packed: "gzip", pack: gzipSync },
      { packed: "deflate", pack: deflateSync },
    ])(
      "keeps a database that holds $packed on this device",
      async ({ pack }) => {
        await withSecret();
        await bed.withDatabase(pack(`echo ${PLANTED}`));

        await bed.kept();

        expect(bed.sent).toEqual([]);
        await expect(bed.states()).resolves.toEqual({ [DATABASE]: "unsure" });
      },
    );

    it("keeps on this device those of a conversation begun before the secrets were lost", async () => {
      await bed.kept();
      vi.spyOn(
        bed.uploads.module.get(FlowSecretService),
        "byteMask",
      ).mockResolvedValue({
        reach: 0,
        bytes: (bytes) => bytes,
        since: new Date("2100-01-01T00:00:00.000Z"),
      });
      await bed.write(OUTPUT, `echo ${PLANTED}`);

      await bed.kept();

      expect(bed.sent).toEqual([]);
      await expect(bed.states()).resolves.toEqual({ [OUTPUT]: "secrets-lost" });
    });

    it("sends a database that holds none, byte for byte", async () => {
      await withSecret();
      await bed.withDatabase("hello", PLANTED.slice(0, 12));

      await bed.kept();

      expect(await bed.contentSent(DATABASE)).toContain("hello");
      await expect(bed.states()).resolves.toEqual({ [DATABASE]: "sent" });
    });
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      await bed.kept();
      const read = await backWithRulesUnread({
        module: bed.uploads.module,
        orgId: CONNECTED_ORGANISATION_ID,
        kind: "side",
        features: SIDE_FEATURES,
        was: "required",
        rule,
        script: (changes) => writeUploadScript(directory, changes),
        meanwhile: async () => {
          await bed.write(OUTPUT, "a large output");
          await bed.kept();
        },
      });
      await bed.settle();
      expect(bed.sent).toEqual([]);

      await read();
      await bed.settle();
      expect(bed.sent.map(({ path }) => path)).toEqual(leaves ? [OUTPUT] : []);
    },
  );
});
