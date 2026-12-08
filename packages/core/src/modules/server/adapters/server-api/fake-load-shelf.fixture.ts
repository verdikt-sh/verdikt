import type {
  LoadHoursStored,
  LoadHourUpload,
  ServerAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

function keyOf(device: string, row: LoadHourUpload): string {
  return [device, row.hour, row.subject, row.subjectKey, row.part].join("/");
}

export class FakeLoadShelf {
  private readonly hours = new Map<string, LoadHourUpload>();

  public put(
    device: string,
    rows: readonly LoadHourUpload[],
  ): ServerAnswer<LoadHoursStored> {
    let stored = 0;
    for (const row of rows) {
      const key = keyOf(device, row);
      if (!this.hours.has(key)) {
        this.hours.set(key, row);
        stored += 1;
      }
    }
    return { ok: true, value: { stored } };
  }
}
