import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { LoadMinuteAggregate } from "@repo/core/modules/load/domain/load-minute/load-minute.aggregate";
import type { LoadMinuteTable } from "@repo/db/sqlite/tables/load-minute.table";
import type { Insertable, Selectable } from "kysely";

export class LoadMinuteMapper implements PersistenceMapper<
  LoadMinuteAggregate,
  LoadMinuteTable
> {
  public toDomain(row: Selectable<LoadMinuteTable>): LoadMinuteAggregate {
    return LoadMinuteAggregate.record({
      minute: row.minute,
      group: {
        subject: row.subject,
        subjectId: row.subject_id,
        part: row.part,
      },
      figures: {
        samples: row.samples,
        cpuMedian: row.cpu_median,
        cpuPeak: row.cpu_peak,
        memoryMedian: row.memory_median,
        memoryPeak: row.memory_peak,
      },
    });
  }

  public toPersistence(
    minute: LoadMinuteAggregate,
  ): Insertable<LoadMinuteTable> {
    return {
      minute: minute.minute,
      subject: minute.group.subject,
      subject_id: minute.group.subjectId,
      part: minute.group.part,
      samples: minute.figures.samples,
      cpu_median: minute.figures.cpuMedian,
      cpu_peak: minute.figures.cpuPeak,
      memory_median: minute.figures.memoryMedian,
      memory_peak: minute.figures.memoryPeak,
    };
  }
}
