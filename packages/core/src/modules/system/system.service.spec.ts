import { FakeSystemAdapter } from "@repo/core/modules/system/adapters/system/fake-system.adapter";
import { SystemService } from "@repo/core/modules/system/system.service";
import { describe, expect, it } from "vitest";

describe("SystemService", () => {
  it("has no boot time until the host is ready", () => {
    const service = new SystemService(new FakeSystemAdapter());

    expect(service.bootMs()).toBeNull();
  });

  it("keeps the first boot time when the clock has moved", () => {
    const system = new FakeSystemAdapter();
    const service = new SystemService(system);
    system.elapsed = 10;
    service.markReady();

    system.elapsed = 99;

    expect(service.markReady()).toBe(10);
    expect(service.bootMs()).toBe(10);
  });

  it("names the process that started the host, the root of the app's own processes", () => {
    const service = new SystemService(
      new FakeSystemAdapter({
        pid: 4242,
        parentPid: 4100,
        platform: "fake",
        startedAt: "2026-01-01T00:00:00.000Z",
      }),
    );

    expect(service.parentPid()).toBe(4100);
  });
});
