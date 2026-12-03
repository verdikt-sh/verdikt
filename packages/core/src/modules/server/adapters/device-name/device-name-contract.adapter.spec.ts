import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type { DeviceNamePort } from "@repo/core/modules/server/adapters/device-name/device-name.port";
import { FakeDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/fake-device-name.adapter";
import { ScutilDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/scutil-device-name.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const SCUTIL = { command: "/usr/sbin/scutil", args: ["--get", "ComputerName"] };

type Created = { names: DeviceNamePort; close: () => Promise<void> };

async function overScutil(
  answer: string | null,
  platform: HostPlatform = "darwin",
): Promise<Created> {
  const bed = await bootProcessService({
    saved: null,
    prepare: (fake) => {
      if (answer !== null) fake.answer(SCUTIL, answer);
    },
    shellReads: null,
  });
  return {
    names: new ScutilDeviceNameAdapter({
      processes: bed.service,
      logger: new FakeLoggerAdapter(),
      hostname: () => "alexs-mbp.local",
      platform,
    }),
    close: async () => {
      await bed.service.stopAll();
      await bed.module.close();
    },
  };
}

describe.each([
  {
    name: "ScutilDeviceNameAdapter",
    create: () => overScutil("MacBook Pro\n"),
  },
  {
    name: "FakeDeviceNameAdapter",
    create: (): Promise<Created> =>
      Promise.resolve({
        names: new FakeDeviceNameAdapter("MacBook Pro"),
        close: () => Promise.resolve(),
      }),
  },
])("$name keeps the device name port's contract", ({ create }) => {
  const opened: Created[] = [];

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((created) => created.close()));
  });

  it("answers the name the user gave this device", async () => {
    const created = await create();
    opened.push(created);

    await expect(created.names.read()).resolves.toBe("MacBook Pro");
  });
});

describe("ScutilDeviceNameAdapter", () => {
  it("falls back on the host name without .local when scutil answers nothing", async () => {
    const created = await overScutil("");

    await expect(created.names.read()).resolves.toBe("alexs-mbp");
    await created.close();
  });

  it("answers the system's name for the device off macOS", async () => {
    const created = await overScutil("MacBook Pro\n", "linux");

    await expect(created.names.read()).resolves.toBe("alexs-mbp");
    await created.close();
  });
});
