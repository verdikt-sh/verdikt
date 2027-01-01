import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { EventBus } from "@nestjs/cqrs";
import {
  MaskedPlacesService,
  SEEN_AT_MOST,
} from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import {
  UPLOAD_TASK,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import { ruleSending } from "@repo/core/test-utils/sending-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootSideFiles,
  type EarlierBed,
  SIDE_FEATURES,
  SIDE_SESSION,
  type SideFilesBed,
} from "@repo/core/test-utils/side-files-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = 'xoxb-"planted"-0123456789-value';

const IN_JSON = JSON.stringify(SECRET).slice(1, -1);

const HIDDEN = "*".repeat(IN_JSON.length);

const SAID = `{"text":"the token is ${IN_JSON}"}\n`;

const SIDE = "tool-results/call-1.txt";

const DATABASE = "session/session.sqlite";

describe("the masked places of a conversation", () => {
  let directory: string;
  let bed: SideFilesBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-place-")));
    await writeUploadScript(directory, { features: SIDE_FEATURES });
    await boot();
  });

  afterEach(async () => {
    await bed.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function boot(earlier: EarlierBed = {}): Promise<void> {
    bed = await bootSideFiles(directory, earlier);
  }

  function learn(): void {
    bed.uploads.module
      .get(FlowSecretService, { strict: false })
      .fleeting.remember([Buffer.from(SECRET)]);
  }

  function sending(sends: boolean): Promise<void> {
    return ruleSending(bed.uploads.module, {
      orgId: CONNECTED_ORGANISATION_ID,
      rules: sends ? {} : { conversations: "never" },
    });
  }

  function keptEvent(): ConversationKeptEvent {
    return new ConversationKeptEvent(
      UPLOAD_TASK,
      SIDE_SESSION,
      bed.conversationId,
      bed.file,
    );
  }

  async function keptUnsent(): Promise<void> {
    await bed.copied();
    bed.uploads.module.get(EventBus).publish(keptEvent());
    await vi.waitFor(async () => {
      expect(await bed.maskedPlaces()).toHaveLength(1);
    });
  }

  async function restart(
    meanwhile: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    const { api, files } = bed.uploads;
    await bed.close();
    await meanwhile();
    await boot({ api, files });
  }

  function said(): string {
    return bed.uploads.api.chunks
      .map(({ gzip }) => gunzipSync(gzip).toString())
      .join("");
  }

  it("masks a past conversation an organization asks for after a restart", async () => {
    learn();
    await bed.converse(SAID);
    await bed.copied();
    await bed.uploads.module.get(MaskedPlacesService).handle(keptEvent());
    await restart();
    await sending(false);
    expect(await bed.uploads.rows()).toEqual([]);

    await sending(true);

    const storage = bed.uploads.module.get(DeviceStorageService, {
      strict: false,
    });
    expect(
      await storage.pastOwed(CONNECTED_ORGANISATION_ID, "conversations"),
    ).not.toBeNull();
    await vi.waitFor(async () => {
      bed.uploads.clock.advance(2000);
      await bed.settle();
      expect(said()).toBe(`{"text":"the token is ${HIDDEN}"}\n`);
    });
  });

  it("masks what is written after a restart, in the conversation and beside it", async () => {
    learn();
    await bed.converse(SAID);
    await bed.kept();

    await restart();
    await bed.converse(`${SAID}${SAID}`);
    await bed.write(SIDE, `again ${IN_JSON}`);
    await bed.kept();

    expect(said()).not.toContain(IN_JSON);
    expect(await bed.contentSent(SIDE)).toBe(`again ${HIDDEN}`);
  });

  it("holds a conversation rewritten since when nothing here shows the secret any more", async () => {
    learn();
    await sending(false);
    await bed.converse(SAID);
    await keptUnsent();

    await restart(async () => {
      await bed.converse(`{"text":"a new beginning"}\n${SAID}`);
      await rm(join(directory, "conversations"), { recursive: true });
    });
    await bed.kept();

    expect(said()).toBe("");
    const [upload] = await bed.uploads.rows();
    expect(upload?.refusal).toBe("secrets-lost");
  });

  it("finds a secret again in the copy or a side file when the conversation was rewritten", async () => {
    learn();
    await sending(false);
    await bed.converse(SAID);
    await bed.write(SIDE, `the output says ${IN_JSON}\n`);
    await keptUnsent();

    await restart(() => bed.converse(`{"text":"a new beginning"}\n${SAID}`));
    await sending(true);
    await bed.kept();

    expect(said()).toBe(
      `{"text":"a new beginning"}\n{"text":"the token is ${HIDDEN}"}\n`,
    );
  });

  it("still holds a database that held a secret, once it changed after a restart", async () => {
    learn();
    await bed.converse();
    await bed.withDatabase(SECRET);
    await bed.kept();
    expect(await bed.states()).toEqual({ [DATABASE]: "holds-secret" });

    await restart();
    await bed.withDatabase("another row");
    await bed.converse('{"type":"user"}\n{"type":"assistant"}\n');
    await bed.kept();

    expect(await bed.states()).toEqual({ [DATABASE]: "holds-secret" });
    expect(await bed.contentSent(DATABASE)).toBe("");
  });

  it("protects a conversation as before once many others were read since", async () => {
    learn();
    await bed.converse(SAID);
    await bed.withDatabase(SECRET);
    await bed.kept();
    const places = bed.uploads.module.get(MaskedPlacesService);

    for (let other = 0; other <= SEEN_AT_MOST; other += 1) {
      await places.recall(
        {
          sessionId: `other-${String(other)}`,
          conversationId: `other-${String(other)}`,
          file: join(directory, "none.jsonl"),
        },
        { beside: true },
      );
    }

    await expect(places.isHeldBack(bed.conversationId, DATABASE)).resolves.toBe(
      true,
    );
    await expect(
      places.recall(
        {
          sessionId: SIDE_SESSION,
          conversationId: bed.conversationId,
          file: bed.file,
        },
        { beside: true },
      ),
    ).resolves.toBe("known");
  });

  it("records at quit what was written after the last time the conversation was kept", async () => {
    await sending(false);
    await bed.converse('{"type":"user"}\n');
    await bed.copied();
    learn();
    await bed.converse(`{"type":"user"}\n${SAID}`);

    await restart();
    await sending(true);
    await bed.kept();

    expect(await bed.maskedPlaces()).toHaveLength(1);
    expect(said()).toBe(`{"type":"user"}\n{"text":"the token is ${HIDDEN}"}\n`);
  });

  it("writes no secret where it says the places, in any form", async () => {
    learn();
    await bed.converse(SAID);
    await bed.write(SIDE, Buffer.from(SECRET).toString("base64"));
    await bed.kept();

    const stored = JSON.stringify(await bed.maskedPlaces());
    expect(stored).toContain('"start"');
    for (const form of [
      SECRET,
      IN_JSON,
      Buffer.from(SECRET).toString("base64"),
      "planted",
    ]) {
      expect(stored).not.toContain(form);
    }
  });
});
