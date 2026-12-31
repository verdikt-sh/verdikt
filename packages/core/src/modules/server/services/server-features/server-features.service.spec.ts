import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ConversationChunkUpload,
  FrictionsStored,
  FrictionUpload,
  PutConversationChunkRefusal,
  PutFrictionsRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { Refusals } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import {
  bootServerService,
  type BootedServer,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import { StubCipher } from "@repo/core/test-utils/server-testing";
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = FAKE_ORGANISATION_ID;

const RAW = new TextEncoder().encode('{"type":"user"}\n');

const CHUNK_REFUSED_AS: Refusals<
  PutConversationChunkRefusal | null,
  PutConversationChunkRefusal
> = {
  "hash-mismatch": () => ({ value: "hash-mismatch" }),
  "too-large": () => ({ value: "too-large" }),
  conflict: () => ({ value: "conflict" }),
  "store-full": () => ({ value: "store-full" }),
};

const FRICTIONS_REFUSED_AS: Refusals<
  FrictionsStored | PutFrictionsRefusal,
  PutFrictionsRefusal
> = { invalid: () => ({ value: "invalid" }) };

const CHUNK: ConversationChunkUpload = {
  copyId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
  conversationId: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b",
  sessionId: "0190a3c2-7b1e-7c00-9000-0000000000b1",
  taskId: "0190a3c2-7b1e-7c00-8000-0000000000d1",
  seq: 0,
  start: 0,
  hash: createHash("sha256").update(RAW).digest("hex"),
  gzip: new Uint8Array(gzipSync(RAW)),
};

const FRICTION: FrictionUpload = {
  id: "0190a3c2-7b1e-7c00-8000-0000000000f1",
  reportedAt: "2026-12-05T09:30:00.000Z",
  sentence: "The test helper is undocumented.",
  taskId: "0190a3c2-7b1e-7c00-8000-0000000000d1",
  sessionId: "0190a3c2-7b1e-7c00-9000-0000000000b1",
  repo: { name: "billing", remote: null },
  model: "claude-opus-4-1",
  claudeCodeVersion: "2.1.120",
  agent: "claude",
  agentVersion: "2.1.120",
};

describe("ServerFeaturesService, through ServerService", () => {
  let directory: string;
  let scriptFile: string;
  let booted: BootedServer;

  async function script(changes: Partial<FakeServerScriptInput>) {
    await writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        features: [CONVERSATIONS_FEATURE],
        ...changes,
      }),
    );
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-server-features-"));
    scriptFile = join(directory, "test-server.json");
    await script({});
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("knows the release of a connected server, and forgets it on disconnect", async () => {
    expect(booted.service.releaseOf(ORG)).toBeNull();

    await booted.service.connect(CONNECT_INPUT);
    expect(booted.service.releaseOf(ORG)).toBe(SERVER_SCRIPT.release);

    await booted.service.disconnect(ORG);
    expect(booted.service.releaseOf(ORG)).toBeNull();
  });

  it("offers a feature the server named when connecting, at once, and forgets it on disconnect", async () => {
    expect(booted.service.offers(ORG, CONVERSATIONS_FEATURE)).toBe(false);

    await booted.service.connect(CONNECT_INPUT);
    expect(booted.service.offers(ORG, CONVERSATIONS_FEATURE)).toBe(true);

    await booted.service.disconnect(ORG);
    expect(booted.service.offers(ORG, CONVERSATIONS_FEATURE)).toBe(false);
  });

  it("takes the features of the next check over those seen when connecting", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await script({ features: [] });

    await booted.service.check(ORG);

    expect(booted.service.offers(ORG, CONVERSATIONS_FEATURE)).toBe(false);
  });

  it("offers no feature the server does not name, nor any of an incompatible server", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await script({ features: [] });
    await booted.service.check(ORG);
    expect(booted.service.offers(ORG, CONVERSATIONS_FEATURE)).toBe(false);

    await script({ appFloor: { protocol: 2, release: "0.4.0" } });
    await booted.service.check(ORG);
    expect(booted.service.offers(ORG, CONVERSATIONS_FEATURE)).toBe(false);
  });

  function chunkSent(chunk: ConversationChunkUpload) {
    return booted.service.callConversationUploads({
      orgId: ORG,
      send: (uploads, session) => uploads.putChunk(session, chunk),
      refusals: CHUNK_REFUSED_AS,
    });
  }

  function frictionSent() {
    return booted.service.callFrictions({
      orgId: ORG,
      send: (frictions, session) => frictions.report(session, [FRICTION]),
      refusals: FRICTIONS_REFUSED_AS,
    });
  }

  it("sends a conversation chunk, and turns a refusal into what its caller names for it", async () => {
    await booted.service.connect(CONNECT_INPUT);

    expect(await chunkSent(CHUNK)).toBeNull();
    expect(await chunkSent({ ...CHUNK, hash: "0".repeat(64) })).toBe(
      "hash-mismatch",
    );
    expect(await chunkSent({ ...CHUNK, seq: 5 })).toBe("conflict");
  });

  it("says how many frictions of a report the server did not hold yet", async () => {
    await booted.service.connect(CONNECT_INPUT);

    expect(await frictionSent()).toEqual({
      stored: 1,
    });
    expect(await frictionSent()).toEqual({
      stored: 0,
    });
  });
});
