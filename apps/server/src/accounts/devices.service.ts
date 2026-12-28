import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import {
  ACCOUNT_REPOSITORY,
  type AccountRepositoryPort,
} from "~/accounts/database/account.repository.port";
import { DeviceNotFoundException } from "~/accounts/domain/accounts.exceptions";
import type { DeviceEntity } from "~/accounts/domain/device/device.entity";

export interface ListedDevice {
  device: DeviceEntity;
  current: boolean;
}

export interface DeviceOwner {
  memberId: string;
  sessionId: string;
}

function currentThenLatest(left: ListedDevice, right: ListedDevice): number {
  return (
    Number(right.current) - Number(left.current) ||
    right.device.lastActiveAt.getTime() - left.device.lastActiveAt.getTime() ||
    right.device.signedInAt.getTime() - left.device.signedInAt.getTime()
  );
}

@Injectable()
export class DevicesService {
  public constructor(
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accounts: AccountRepositoryPort,
    private readonly clock: ClockService,
  ) {}

  public async list({
    memberId,
    sessionId,
  }: DeviceOwner): Promise<ListedDevice[]> {
    const devices = await this.accounts.listDevices({
      memberId,
      at: this.clock.now(),
    });
    return devices
      .map((device) => ({ device, current: device.id === sessionId }))
      .toSorted(currentThenLatest);
  }

  public async signOut({
    memberId,
    deviceId,
  }: {
    memberId: string;
    deviceId: string;
  }): Promise<void> {
    if (!(await this.accounts.signOutDevice({ memberId, deviceId }))) {
      throw new DeviceNotFoundException();
    }
  }
}
