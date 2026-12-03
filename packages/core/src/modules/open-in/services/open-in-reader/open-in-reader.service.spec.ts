import { CommandBus } from "@nestjs/cqrs";
import { DETECTED_APPS_PORT } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import type { FakeDetectedAppsAdapter } from "@repo/core/modules/open-in/adapters/detected-apps/fake-detected-apps.adapter";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import { OpenInReaderService } from "@repo/core/modules/open-in/services/open-in-reader/open-in-reader.service";
import {
  bootOpenIn,
  type OpenInBed,
} from "@repo/core/test-utils/open-in-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const TMUX = {
  id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
  kind: "command" as const,
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

describe("OpenInReaderService", () => {
  let bed: OpenInBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function boot(): Promise<OpenInReaderService> {
    bed = await bootOpenIn({ detected: ["com.apple.finder", "dev.zed.Zed"] });
    await bed.module
      .get(CommandBus)
      .execute(new SaveOpenInCommand({ items: [TMUX] }));
    return bed.module.get(OpenInReaderService);
  }

  it("reads the stored list merged with the apps this device has", async () => {
    const reader = await boot();

    await expect(reader.read()).resolves.toEqual({
      items: [
        TMUX,
        { id: "zed", kind: "editor", name: "Zed", hidden: false },
        { id: "finder", kind: "finder", name: "Finder", hidden: false },
      ],
      detected: true,
    });
  });

  it("reads the stored list alone without detecting anything", async () => {
    const reader = await boot();
    const apps = bed.module.get<symbol, FakeDetectedAppsAdapter>(
      DETECTED_APPS_PORT,
    );
    const detect = vi.spyOn(apps, "detect");

    await expect(reader.stored()).resolves.toEqual([TMUX]);
    expect(detect).not.toHaveBeenCalled();
  });
});
