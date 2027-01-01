import { Inject, Injectable } from "@nestjs/common";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import type { LoadUploadPosition } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";

@Injectable()
export class WaitingLoadService {
  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async countAfter(
    { hour, group }: LoadUploadPosition,
    before: Date,
  ): Promise<number> {
    const { count } = await this.db
      .selectFrom("load_hour")
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .where("hour", group === null ? ">" : ">=", hour)
      .where("hour", "<", before)
      .executeTakeFirstOrThrow();
    return Number(count);
  }
}
