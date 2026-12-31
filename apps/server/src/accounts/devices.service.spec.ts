import { ClockService } from "@repo/core/modules/clock/clock.service";
import { describe, expect, it, vi } from "vitest";

import type { AccountRepositoryPort } from "~/accounts/database/account.repository.port";
import { DevicesService } from "~/accounts/devices.service";
import { DeviceEntity } from "~/accounts/domain/device/device.entity";

const NOW = new Date("2026-11-14T10:00:00.000Z");

function deviceOf(
  id: string,
  { signedIn, active }: { signedIn: number; active: number },
): DeviceEntity {
  return new DeviceEntity({
    id,
    props: { memberId: "member-1", name: id, appVersion: null },
    createdAt: new Date(NOW.getTime() - signedIn),
    updatedAt: new Date(NOW.getTime() - active),
  });
}

function devicesOf(devices: readonly DeviceEntity[]) {
  const listDevices = vi.fn(() => Promise.resolve(devices));
  const signOutDevice = vi.fn(
    ({ memberId, deviceId }: { memberId: string; deviceId: string }) =>
      Promise.resolve(
        devices.some(
          (device) => device.id === deviceId && device.memberId === memberId,
        ),
      ),
  );
  const service = new DevicesService(
    { listDevices, signOutDevice } as unknown as AccountRepositoryPort,
    new ClockService({
      now: () => NOW,
      elapsed: () => 0,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => undefined }),
    }),
  );
  return { service, listDevices, signOutDevice };
}

describe("DevicesService", () => {
  it("lists this device first, then the last active, then the last signed in", async () => {
    const { service, listDevices } = devicesOf([
      deviceOf("idle", { signedIn: 900, active: 500 }),
      deviceOf("signed-in-first", { signedIn: 800, active: 100 }),
      deviceOf("this-one", { signedIn: 999, active: 999 }),
      deviceOf("signed-in-last", { signedIn: 700, active: 100 }),
    ]);

    const listed = await service.list({
      memberId: "member-1",
      sessionId: "this-one",
    });

    expect(listed.map(({ device, current }) => [device.id, current])).toEqual([
      ["this-one", true],
      ["signed-in-last", false],
      ["signed-in-first", false],
      ["idle", false],
    ]);
    expect(listDevices).toHaveBeenCalledExactlyOnceWith({
      memberId: "member-1",
      at: NOW,
    });
  });

  it("signs out a device of the member, and says one of another member is not found", async () => {
    const { service, signOutDevice } = devicesOf([
      deviceOf("mine", { signedIn: 1, active: 1 }),
    ]);

    await expect(
      service.signOut({ memberId: "member-1", deviceId: "mine" }),
    ).resolves.toBeUndefined();
    await expect(
      service.signOut({ memberId: "member-2", deviceId: "mine" }),
    ).rejects.toMatchObject({ code: "DEVICE.NOT_FOUND" });
    expect(signOutDevice).toHaveBeenLastCalledWith({
      memberId: "member-2",
      deviceId: "mine",
    });
  });
});
