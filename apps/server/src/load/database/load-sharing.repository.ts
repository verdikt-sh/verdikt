import { Inject, Injectable } from "@nestjs/common";

import { LOAD_DB, type LoadDb } from "~/load/database/load.tables";

export interface DeviceLoadSharing {
  deviceId: string;
  memberId: string;
  shares: boolean;
}

@Injectable()
export class LoadSharingRepository {
  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async save({
    deviceId,
    memberId,
    shares,
    updatedAt,
  }: DeviceLoadSharing & { updatedAt: Date }): Promise<void> {
    await this.db
      .insertInto("load_sharing")
      .values({
        device_id: deviceId,
        member_id: memberId,
        shares,
        updated_at: updatedAt,
      })
      .onConflict((conflict) =>
        conflict.column("device_id").doUpdateSet({
          member_id: memberId,
          shares,
          updated_at: updatedAt,
        }),
      )
      .execute();
  }

  public async all(): Promise<DeviceLoadSharing[]> {
    const rows = await this.db
      .selectFrom("load_sharing")
      .select(["device_id", "member_id", "shares"])
      .execute();
    return rows.map((row) => ({
      deviceId: row.device_id,
      memberId: row.member_id,
      shares: row.shares,
    }));
  }
}
