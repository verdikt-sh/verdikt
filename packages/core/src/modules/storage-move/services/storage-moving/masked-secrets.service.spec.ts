import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { EarlierBed } from "@repo/core/test-utils/side-files-testing";
import {
  bootStorageMoves,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SECRET = "xoxb-planted-0123456789-value";

const SAID = `{"text":"the token is ${SECRET}"}\n`;

const SIDE = "tool-results/call-1.txt";

function secretsOf(bed: StorageMoveBed): FlowSecretService {
  return bed.module.get(FlowSecretService, { strict: false });
}

function sent({ side }: StorageMoveBed): string {
  return [...side.uploads.api.chunks, ...side.sent]
    .map(({ gzip }) => gunzipSync(gzip).toString())
    .join("");
}

async function passes(bed: StorageMoveBed): Promise<void> {
  for (let pass = 0; pass < 4; pass += 1) {
    await bed.pass({ days: 0.1 });
    await bed.side.settle();
  }
}

describe("a move and the secrets Verdikt only knew until it was restarted", () => {
  let directory: string;
  let bed: StorageMoveBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-mask-")));
    await boot();
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function boot(earlier: EarlierBed = {}): Promise<void> {
    bed = await bootStorageMoves(directory, earlier);
  }

  async function restart(): Promise<void> {
    const { api, files } = bed.side.uploads;
    await bed.side.close();
    await boot({ api, files });
  }

  async function sentMasked(beside: string | null = null): Promise<void> {
    secretsOf(bed).fleeting.remember([Buffer.from(SECRET)]);
    await bed.side.converse(SAID);
    if (beside !== null) {
      await bed.side.write(SIDE, beside);
    }
    await bed.side.kept();
    await bed.archive();
    expect(sent(bed)).toContain("the token is *****");
  }

  it("says before a move that what comes back hides secrets, even after a restart", async () => {
    await sentMasked();
    await expect(bed.previewed()).resolves.toMatchObject({
      count: 1,
      hidesSecrets: true,
    });

    await restart();

    await expect(bed.previewed()).resolves.toMatchObject({
      count: 1,
      hidesSecrets: true,
    });
  });

  it("says nothing of secrets when none of what moves can hold one", async () => {
    await bed.side.converse(SAID);
    await bed.side.kept();
    await bed.archive();

    await expect(bed.previewed()).resolves.toMatchObject({
      count: 1,
      hidesSecrets: false,
    });
  });

  it("proves the masked copy after a restart, and never sends the secret", async () => {
    await sentMasked(`output: ${SECRET}\n`);

    await restart();
    await bed.moveAfter(0);
    await passes(bed);

    expect(sent(bed)).not.toContain(SECRET);
    expect((await bed.row())?.state).toBe("waiting");
    expect((await bed.row())?.reason).toBeNull();
  });

  it("keeps here a conversation whose server copy hides what is readable here, and says why", async () => {
    await sentMasked();
    await bed.side.forgetMaskedPlaces();

    await restart();
    await bed.moveAfter(0);
    await passes(bed);

    expect(sent(bed)).not.toContain(SECRET);
    expect((await bed.row())?.reason).toBe("secret-forgotten");
    expect(await bed.hasFile()).toBe(true);
  });

  it("looks past a damaged piece for a secret the server's copy hides", async () => {
    await sentMasked();
    await bed.side.forgetMaskedPlaces();
    await restart();
    bed.changeWhatIsRead((raw) =>
      Buffer.from(raw.toString().replace("text", "tent")),
    );

    await bed.moveAfter(0);
    await passes(bed);

    expect(sent(bed)).not.toContain(SECRET);
    expect((await bed.row())?.reason).toBe("secret-forgotten");
  });

  it("keeps masking a secret deleted from the app", async () => {
    const secrets = secretsOf(bed);
    await secrets.set({ name: "SLACK", value: SECRET, flows: null, tools: [] });
    await bed.side.converse(SAID);
    await bed.side.kept();
    await bed.archive();

    await secrets.forget("SLACK");
    await bed.moveAfter(0);
    await passes(bed);

    expect(sent(bed)).toContain("the token is *****");
    expect(sent(bed)).not.toContain(SECRET);
  });
});
