import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
} from "@repo/core/modules/device-storage/device-storage.service";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";

const DAY_LENGTH = "2026-12-30".length;

@Injectable()
export class LoadStorageService implements OnModuleInit {
  public constructor(
    @Inject(LOAD_DB) private readonly db: LoadDb,
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.registerListed({
      name: "load",
      isSlow: false,
      items: () => this.days(),
      remove: null,
    });
  }

  private async days(): Promise<ListedItem[]> {
    const bytes = await this.storage.kindTableBytes("load");
    const hours = await this.db
      .selectFrom("load_hour")
      .select(({ fn }) => ["hour", fn.countAll<number>().as("rows")])
      .groupBy("hour")
      .orderBy("hour")
      .execute();
    if (hours.length === 0) {
      return bytes === 0
        ? []
        : [listedItem({ id: "load", name: "Load of this device", bytes })];
    }
    const whole = hours.reduce((sum, { rows }) => sum + rows, 0);
    const days = Map.groupBy(hours, ({ hour }) =>
      hour.toISOString().slice(0, DAY_LENGTH),
    );
    return [...days].map(([day, held]) =>
      listedItem({
        id: day,
        name: `Load of ${day}`,
        bytes: Math.round(
          (bytes * held.reduce((sum, { rows }) => sum + rows, 0)) / whole,
        ),
        writtenAt: Math.max(...held.map(({ hour }) => hour.getTime())),
      }),
    );
  }
}
