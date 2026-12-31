import { rm } from "node:fs/promises";

import { ToolNotFoundException } from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import {
  type UnattendedCallEnded,
  UnattendedToolService,
} from "@repo/core/modules/tool/services/unattended-tool/unattended-tool.service";
import {
  bootRealTools,
  type RealToolBed,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SLOW_MS = 30_000;
const PHONE = "phone/notify";

describe("UnattendedToolService", { timeout: SLOW_MS }, () => {
  let top: string;
  let bed: RealToolBed;
  let service: UnattendedToolService;

  beforeEach(async () => {
    top = await realToolsFolder();
    bed = await bootRealTools({ top });
    service = bed.module.get(UnattendedToolService, { strict: false });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(top, { recursive: true, force: true });
  });

  async function put(...lines: string[]): Promise<void> {
    await bed.put(
      `home/.verdikt/tools/${PHONE}.sh`,
      ["#!/bin/sh", "# Sends.", "# notifier: true", ...lines, ""].join("\n"),
    );
  }

  async function trusted(): Promise<void> {
    const tool = await service.named("notifier", PHONE);
    await service.trustShown(PHONE, tool?.fingerprint ?? "");
  }

  async function ran(): Promise<UnattendedCallEnded | null> {
    const started = await service.run({
      name: PHONE,
      given: { values: {}, arguments: [] },
      caller: { kind: "notification", event: "test" },
      hasNoTimeLimit: false,
    });
    return (await started?.ended) ?? null;
  }

  it("lists the personal tools whose header holds the line, with their trust", async () => {
    await put("echo {}");
    await bed.put("home/.verdikt/tools/other.sh", "#!/bin/sh\n# Other.\n");

    await expect(service.all("notifier")).resolves.toMatchObject([
      { name: PHONE, trust: "new", problem: null },
    ]);
    await expect(service.named("notifier", "other")).resolves.toBeNull();
  });

  it("trusts the version that was shown, and no other", async () => {
    await put("echo {}");
    const shown = (await service.named("notifier", PHONE))?.fingerprint ?? "";
    await put("echo changed");

    await expect(service.trustShown(PHONE, shown)).resolves.toBe(false);
    expect((await service.named("notifier", PHONE))?.trust).toBe("new");
    await trusted();
    expect((await service.named("notifier", PHONE))?.trust).toBe("trusted");
  });

  it("refuses a tool nobody trusts, without asking", async () => {
    await put("echo {}");

    await expect(ran()).resolves.toMatchObject({
      status: "refused",
      ending: "refused",
      exitCode: null,
    });
    expect(bed.tools.flowQuestions()).toEqual([]);
  });

  it("gives how a call ended, with its exit code", async () => {
    await put('echo "the key is refused" >&2', "exit 77");
    await trusted();

    await expect(ran()).resolves.toEqual({
      status: "failed",
      ending: "code",
      exitCode: 77,
      failure: "the key is refused",
      outputs: [],
    });
  });

  it("does not run a tool that is gone", async () => {
    await expect(ran()).rejects.toBeInstanceOf(ToolNotFoundException);
  });
});
