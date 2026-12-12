import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  LoadHoursStored,
  LoadHourUpload,
  ServerAnswer,
  ServerLoadPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

function keyOf(device: string, row: LoadHourUpload): string {
  return [device, row.hour, row.subject, row.subjectKey, row.part].join("/");
}

export class FakeLoadShelf implements ServerLoadPort {
  private readonly hours = new Map<string, LoadHourUpload>();

  public constructor(
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
  ) {}

  public async putHours(
    session: SessionKey,
    rows: readonly LoadHourUpload[],
  ): Promise<ServerAnswer<LoadHoursStored>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    let stored = 0;
    for (const row of rows) {
      const key = keyOf(session.token, row);
      if (!this.hours.has(key)) {
        this.hours.set(key, row);
        stored += 1;
      }
    }
    return { ok: true, value: { stored } };
  }

  public async share(
    session: SessionKey,
    _shares: boolean,
  ): Promise<ServerAnswer<null>> {
    const granted = await this.member(session);
    return "failure" in granted ? granted : { ok: true, value: null };
  }
}
