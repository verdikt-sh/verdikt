import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import type { LoadHourTable } from "@repo/db/sqlite/tables/load-hour.table";
import type { Insertable, Selectable } from "kysely";

export class RollUpMapper implements PersistenceMapper<
  RollUpAggregate,
  LoadHourTable
> {
  public toDomain(row: Selectable<LoadHourTable>): RollUpAggregate {
    return RollUpAggregate.make({
      hour: row.hour,
      group: {
        subject: row.subject,
        subjectId: row.subject_id,
        part: row.part,
      },
      figures: {
        minutes: row.minutes,
        cpuMedian: row.cpu_median,
        cpuPeak: row.cpu_peak,
        memoryMedian: row.memory_median,
        memoryPeak: row.memory_peak,
      },
    });
  }

  public toPersistence(rollUp: RollUpAggregate): Insertable<LoadHourTable> {
    return {
      hour: rollUp.hour,
      subject: rollUp.group.subject,
      subject_id: rollUp.group.subjectId,
      part: rollUp.group.part,
      minutes: rollUp.figures.minutes,
      cpu_median: rollUp.figures.cpuMedian,
      cpu_peak: rollUp.figures.cpuPeak,
      memory_median: rollUp.figures.memoryMedian,
      memory_peak: rollUp.figures.memoryPeak,
    };
  }
}
