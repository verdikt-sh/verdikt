import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { CoreConversationUploadService } from "@repo/core/modules/conversation-upload/conversation-upload.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  ConversationChunkContent,
  ServerAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  MIB,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootSideFiles,
  SIDE_FEATURES,
  SIDE_SESSION,
  type SideFilesBed,
} from "@repo/core/test-utils/side-files-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const AGENT = "subagents/agent-a1.jsonl";
const OUTPUT = "tool-results/call-1.txt";
const DATABASE = "session/session.sqlite";
const PLANTED = "xoxb-planted-upload-secret-7730";
const SAID = '{"type":"user"}\n';

function other(): Uint8Array {
  return new Uint8Array(gzipSync("not what was sent"));
}

describe("CoreConversationUploadService", () => {
  let directory: string;
  let bed: SideFilesBed;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-server-copy-")),
    );
    await writeUploadScript(directory, { features: SIDE_FEATURES });
    bed = await bootSideFiles(directory);
    await bed.converse(SAID);
  });

  afterEach(async () => {
    await bed.close();
    await rm(directory, { recursive: true, force: true });
  });

  function copies(): CoreConversationUploadService {
    return bed.uploads.module.get(CoreConversationUploadService);
  }

  function broughtBack(): ReturnType<SessionService["kept"]["bringBackWhole"]> {
    return bed.uploads.module
      .get(SessionService)
      .kept.bringBackWhole(SIDE_SESSION, { evenIfHere: false });
  }

  function tamper(
    change: (content: ConversationChunkContent) => Uint8Array,
    of: (copyId: string) => boolean = () => true,
  ): void {
    const port = bed.uploads.api.conversationCopies;
    const read = port.readChunk.bind(port);
    vi.spyOn(port, "readChunk").mockImplementation(async (session, chunk) => {
      const answer: ServerAnswer<
        ConversationChunkContent,
        "copy-gone" | "chunk-gone"
      > = await read(session, chunk);
      return answer.ok && of(chunk.copyId)
        ? { ok: true, value: { ...answer.value, gzip: change(answer.value) } }
        : answer;
    });
  }

  it("names the exact copy of a session, and what became of each file beside it", async () => {
    await expect(copies().serverCopyOf(SIDE_SESSION)).resolves.toBeNull();
    await bed.write(OUTPUT, "a large output");
    await bed.kept();

    await expect(copies().serverCopyOf(SIDE_SESSION)).resolves.toEqual({
      orgId: CONNECTED_ORGANISATION_ID,
      copyId: await bed.copyId(),
      sessionId: SIDE_SESSION,
      sentSince: expect.any(Date),
      bytes: SAID.length,
      hasReachedEnd: true,
      state: "following",
      beside: [{ path: OUTPUT, bytes: 14, state: "sent" }],
    });
  });

  describe("read back", () => {
    it("is equal once every byte of the conversation and of the files beside it is there", async () => {
      await bed.write(AGENT, "a subagent\n");
      await bed.write(OUTPUT, Buffer.alloc(2.5 * MIB, "0123456789"));
      await bed.kept();

      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "equal",
        copyId: await bed.copyId(),
        bytes: SAID.length + 11 + 2.5 * MIB,
        files: [
          expect.objectContaining({ path: null }),
          expect.objectContaining({ path: "subagents/agent-a1.jsonl" }),
          expect.objectContaining({ path: "tool-results/call-1.txt" }),
        ],
        isMasked: false,
      });
    });

    it("is equal, and says so, where only a secret was masked", async () => {
      await bed.uploads.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: PLANTED,
        flows: null,
        tools: [],
      });
      await bed.write(OUTPUT, `echo ${PLANTED}\n`);
      await bed.kept();

      await expect(copies().readBack(SIDE_SESSION)).resolves.toMatchObject({
        kind: "equal",
        isMasked: true,
      });
    });

    it("says what was never sent, and what was not sent yet", async () => {
      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "missing",
        path: null,
        why: "never-sent",
      });
      await bed.kept();
      await bed.write(OUTPUT, "written since");
      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "missing",
        path: OUTPUT,
        why: "not-sent-yet",
      });
      await bed.kept();
      await bed.write(OUTPUT, "written again");
      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "missing",
        path: OUTPUT,
        why: "not-sent-yet",
      });
      vi.spyOn(bed.uploads.uploads, "handle").mockResolvedValue();
      await bed.converse(`${SAID}${SAID}`);
      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "missing",
        path: null,
        why: "not-sent-yet",
      });
    });

    it("says why a file stays on this device", async () => {
      await bed.uploads.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: PLANTED,
        flows: null,
        tools: [],
      });
      await bed.withDatabase(PLANTED);
      await bed.kept();

      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "missing",
        path: DATABASE,
        why: "holds-secret",
      });
    });

    it("differs when one byte does, in the conversation or beside it", async () => {
      await bed.write(OUTPUT, "a large output");
      await bed.kept();
      const main = await bed.copyId();

      let isMainDamaged = false;
      tamper(other, (copyId) => isMainDamaged || copyId !== main);
      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "differs",
        path: OUTPUT,
      });
      isMainDamaged = true;
      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "differs",
        path: null,
      });
    });

    it("says what the server let go of", async () => {
      await bed.kept();
      bed.uploads.api.conversations.prune(await bed.copyId(), 1);

      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "missing",
        path: null,
        why: "pruned",
      });
    });

    it("is unreachable with its server", async () => {
      await bed.kept();
      await bed.uploads.script({ answers: "unreachable" });

      await expect(copies().readBack(SIDE_SESSION)).resolves.toEqual({
        kind: "unreachable",
      });
    });

    it("is equal again once sent again under a new name", async () => {
      await bed.write(OUTPUT, "a large output");
      await bed.kept();
      const before = await bed.copyId();

      await copies().sendAgain(SIDE_SESSION);

      const answer = await copies().readBack(SIDE_SESSION);
      expect(answer).toMatchObject({
        kind: "equal",
        files: [{ path: null }, { path: "tool-results/call-1.txt" }],
      });
      expect(await bed.copyId()).not.toBe(before);
      expect(bed.sent).toHaveLength(2);
    });
  });

  describe("brought back", () => {
    it("puts the conversation and every file beside it where they were", async () => {
      const large = Buffer.alloc(1.5 * MIB, "0123456789");
      await bed.write(AGENT, "a subagent\n");
      await bed.write(OUTPUT, large);
      await bed.write("tool-results/empty.txt", "");
      await bed.kept();
      await bed.lose();

      await expect(broughtBack()).resolves.toBe("put-back");

      await expect(readFile(bed.file, "utf8")).resolves.toBe(SAID);
      expect((await bed.read(AGENT)).toString("utf8")).toBe("a subagent\n");
      expect((await bed.read(OUTPUT)).equals(large)).toBe(true);
      expect((await bed.read("tool-results/empty.txt")).length).toBe(0);
      await expect(broughtBack()).resolves.toBe("here");
    });

    it("puts a file of its agent back from the copy this device kept, without the server", async () => {
      await bed.write(AGENT, "a subagent\n");
      await bed.kept();
      await rm(join(directory, "projects"), { recursive: true });
      await bed.uploads.script({ answers: "unreachable" });

      await expect(broughtBack()).resolves.toBe("here");

      expect((await bed.read(AGENT)).toString("utf8")).toBe("a subagent\n");
    });

    it("never writes over a file written since", async () => {
      await bed.write(AGENT, "a subagent\n");
      await bed.kept();
      await bed.lose();
      await bed.write(AGENT, "written since\n");

      await expect(broughtBack()).resolves.toBe("put-back");

      expect((await bed.read(AGENT)).toString("utf8")).toBe("written since\n");
    });

    it("puts nothing back while the server is out of reach half way", async () => {
      await bed.write(AGENT, "a subagent\n");
      await bed.kept();
      await bed.lose();
      vi.spyOn(
        bed.uploads.api.conversationCopies,
        "listSides",
      ).mockResolvedValue({ ok: false, failure: "unreachable" });

      await expect(broughtBack()).resolves.toBe("unreachable");
      await expect(readFile(bed.file)).rejects.toThrow("ENOENT");
    });

    it("is gone without the database its agent cannot do without", async () => {
      await bed.withDatabase("hello");
      await bed.choose(false);
      await bed.kept();
      await bed.lose();

      await expect(broughtBack()).resolves.toBe("gone");
      await expect(readFile(bed.file)).rejects.toThrow("ENOENT");
    });

    it("puts that database back whole", async () => {
      await bed.withDatabase("hello");
      await bed.kept();
      await bed.lose();

      await expect(broughtBack()).resolves.toBe("put-back");

      expect((await bed.read(DATABASE)).includes("hello")).toBe(true);
      await expect(copies().readBack(SIDE_SESSION)).resolves.toMatchObject({
        kind: "equal",
      });
    });

    it("takes the copy this device sent last, though an older one is longer", async () => {
      await bed.converse(`${SAID}${SAID}${SAID}`);
      await bed.kept();
      await bed.converse("{}\n");
      await bed.write(AGENT, "a subagent\n");
      await bed.kept();
      await bed.lose();

      await expect(broughtBack()).resolves.toBe("put-back");

      await expect(readFile(bed.file, "utf8")).resolves.toBe("{}\n");
      expect((await bed.read(AGENT)).toString("utf8")).toBe("a subagent\n");
    });

    it("leaves out a file that came back damaged, and brings the others", async () => {
      await bed.write(AGENT, "a subagent\n");
      await bed.write(OUTPUT, "a large output");
      await bed.kept();
      await bed.lose();
      const damaged = bed.sent.find(({ path }) => path === OUTPUT)?.fileId;
      tamper(
        () => new Uint8Array(gzipSync("damaged")),
        (copyId) => copyId === damaged,
      );

      await expect(broughtBack()).resolves.toBe("put-back");

      expect((await bed.read(AGENT)).toString("utf8")).toBe("a subagent\n");
      await expect(bed.read(OUTPUT)).rejects.toThrow("ENOENT");
    });
  });

  it("keeps nothing it cannot read as a secret-free database", async () => {
    await bed.withDatabase("hello");
    await writeFile(bed.databaseFile, "no longer a database, longer than 16");

    await bed.kept();

    expect(bed.sent).toEqual([]);
    await expect(bed.states()).resolves.toEqual({ [DATABASE]: "unreadable" });
  });
});
