import { Inject, Injectable } from "@nestjs/common";
import { SEND_KINDS } from "@repo/server-contract/send-rule";

import type {
  DeviceReport,
  SendReport,
  SendReportRepositoryPort,
} from "~/sending/database/send-report.repository.port";
import { SENDING_DB, type SendingDb } from "~/sending/database/sending.tables";

@Injectable()
export class SendReportRepository implements SendReportRepositoryPort {
  public constructor(@Inject(SENDING_DB) private readonly db: SendingDb) {}

  public async replace({
    memberId,
    deviceId,
    sends,
    at,
  }: DeviceReport): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("send_report")
        .where("device_id", "=", deviceId)
        .execute();
      if (sends.size === 0) {
        return;
      }
      await trx
        .insertInto("send_report")
        .values(
          [...sends].map(([kind, isSent]) => ({
            device_id: deviceId,
            kind,
            member_id: memberId,
            sends: isSent,
            reported_at: at,
          })),
        )
        .onConflict((conflict) =>
          conflict.columns(["device_id", "kind"]).doUpdateSet((eb) => ({
            sends: eb.ref("excluded.sends"),
            reported_at: eb.ref("excluded.reported_at"),
          })),
        )
        .execute();
    });
  }

  public async all(): Promise<SendReport[]> {
    const rows = await this.db
      .selectFrom("send_report")
      .select(["member_id", "device_id", "kind", "sends"])
      .execute();
    return rows.flatMap((row) => {
      const kind = SEND_KINDS.find((known) => known === row.kind);
      return kind === undefined
        ? []
        : [
            {
              memberId: row.member_id,
              deviceId: row.device_id,
              kind,
              sends: row.sends,
            },
          ];
    });
  }

  public async devicesOf(memberId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("send_report")
      .select("device_id")
      .distinct()
      .where("member_id", "=", memberId)
      .execute();
    return rows.map((row) => row.device_id);
  }

  public async forget(deviceIds: readonly string[]): Promise<void> {
    if (deviceIds.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("send_report")
      .where("device_id", "in", deviceIds)
      .execute();
  }
}
