import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SetStoragePolicyCommand } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.command";
import { SetStoragePolicyCommandHandler } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.command-handler";
import {
  StorageConfirmationNeededException,
  StoragePolicyChangedException,
} from "@repo/core/modules/insights/domain/insights/insights.exceptions";
import { PreviewStoragePolicyQuery } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.query";
import { PreviewStoragePolicyQueryHandler } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.query-handler";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  bootServerService,
  type BootedServer,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import {
  CONNECTED_ORGANISATION_ID,
  StubCipher,
} from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const LIMITS = {
  orgId: CONNECTED_ORGANISATION_ID,
  kind: "frictions",
  keep: true,
  maxAgeDays: 30,
  afterArchiveDays: null,
  maxBytes: null,
  whenFull: "delete",
} as const;

function preview(): PreviewStoragePolicyQuery {
  return new PreviewStoragePolicyQuery(LIMITS);
}

function set(confirmed: boolean, revision: number): SetStoragePolicyCommand {
  return new SetStoragePolicyCommand({ ...LIMITS, confirmed, revision });
}

describe("setting what the server keeps", () => {
  let directory: string;
  let booted: BootedServer;
  let previews: PreviewStoragePolicyQueryHandler;
  let sets: SetStoragePolicyCommandHandler;

  async function connect(role: "admin" | "member"): Promise<void> {
    const scriptFile = join(directory, "test-server.json");
    await writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        features: ["insights"],
        accounts: [
          {
            email: CONNECT_INPUT.email,
            password: CONNECT_INPUT.password,
            role,
          },
        ],
        insights: { leaving: { bytes: 1_200, count: 3 } },
      }),
    );
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
    await booted.service.connect(CONNECT_INPUT);
    previews = new PreviewStoragePolicyQueryHandler(booted.service);
    sets = new SetStoragePolicyCommandHandler(booted.service);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-storage-"));
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("tells what a limit deletes, then sets it once confirmed", async () => {
    await connect("admin");

    await expect(previews.execute(preview())).resolves.toEqual({
      bytes: 1_200,
      count: 3,
      heldBytes: null,
      effectiveAt: null,
      revision: 1,
    });
    await expect(sets.execute(set(true, 1))).resolves.toEqual({
      revision: 2,
      effectiveAt: null,
    });
  });

  it("asks for a confirmation when the limit deletes something", async () => {
    await connect("admin");

    await expect(sets.execute(set(false, 1))).rejects.toThrow(
      StorageConfirmationNeededException,
    );
  });

  it("says the limit changed meanwhile", async () => {
    await connect("admin");
    await sets.execute(set(true, 1));

    await expect(sets.execute(set(true, 1))).rejects.toThrow(
      StoragePolicyChangedException,
    );
  });

  it("says a member is not allowed", async () => {
    await connect("member");

    await expect(previews.execute(preview())).rejects.toThrow(
      ServerNotAllowedException,
    );
    await expect(sets.execute(set(true, 1))).rejects.toThrow(
      ServerNotAllowedException,
    );
  });
});
