import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  bootServerService,
  type BootedServer,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import { StubCipher } from "@repo/core/test-utils/server-testing";
import {
  CONVERSATION_READING_FEATURE,
  CONVERSATIONS_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = FAKE_ORGANISATION_ID;
const RAW = new TextEncoder().encode("{}\n");
const HASH = createHash("sha256").update(RAW).digest("hex");
const GZIP = new Uint8Array(gzipSync(RAW));

function idOf(kind: string, index: number): string {
  return `0190a3c2-7b1e-7c00-${kind}-${String(index).padStart(12, "0")}`;
}

describe("ConversationCopiesService, through ServerService", () => {
  let directory: string;
  let scriptFile: string;
  let booted: BootedServer;

  function script(changes: Partial<FakeServerScriptInput> = {}) {
    return writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        features: [CONVERSATIONS_FEATURE, CONVERSATION_READING_FEATURE],
        ...changes,
      }),
    );
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-conversation-copies-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
    await booted.service.connect(CONNECT_INPUT);
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function send(index: number) {
    return booted.service.callConversationUploads<null, never>({
      orgId: ORG,
      send: async (uploads, session) => {
        const put = await uploads.putChunk(session, {
          copyId: idOf("8000", index),
          conversationId: `conversation-${String(index)}`,
          sessionId: idOf("9000", index),
          taskId: idOf("a000", 1),
          seq: 0,
          start: 0,
          hash: HASH,
          gzip: GZIP,
        });
        if (!put.ok) throw new Error("the server did not take the chunk");
        return put;
      },
      refusals: {},
    });
  }

  function list(count: number) {
    return booted.service.conversationCopies({
      orgId: ORG,
      sessionIds: Array.from({ length: count }, (_, index) =>
        idOf("9000", index),
      ),
    });
  }

  it("lists the copies of any number of sessions, page after page", async () => {
    const sent = [0, 1, 2, 3, 4, 150];
    for (const index of sent) {
      await send(index);
    }

    const copies = await list(151);

    expect(
      copies === "not-offered"
        ? copies
        : copies
            .map(({ id }) => id)
            .toSorted((one, other) => (one < other ? -1 : 1)),
    ).toEqual(sent.map((index) => idOf("8000", index)));
  });

  it("asks nothing for no session", async () => {
    await expect(list(0)).resolves.toEqual([]);
  });

  it("reads one chunk, and says which copy or chunk is gone", async () => {
    await send(0);
    const chunk = { orgId: ORG, copyId: idOf("8000", 0), seq: 0 };

    await expect(booted.service.readConversationChunk(chunk)).resolves.toEqual({
      hash: HASH,
      gzip: GZIP,
    });
    booted.server.conversations.prune(chunk.copyId, 1);
    await expect(booted.service.readConversationChunk(chunk)).resolves.toBe(
      "chunk-gone",
    );
    await expect(
      booted.service.readConversationChunk({
        ...chunk,
        copyId: idOf("8000", 9),
      }),
    ).resolves.toBe("copy-gone");
  });

  it("asks a server that does not name the feature for nothing", async () => {
    await send(0);
    await script({ features: [CONVERSATIONS_FEATURE] });
    await booted.service.check(ORG);

    await expect(list(1)).resolves.toBe("not-offered");
  });

  it("says a server out of reach is out of reach, not outdated", async () => {
    await script({ answers: "unreachable" });
    await booted.service.check(ORG);

    await expect(list(1)).rejects.toBeInstanceOf(ServerUnreachableException);
  });
});
