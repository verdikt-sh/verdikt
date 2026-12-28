import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import { readFakeSyncScript } from "@repo/core/modules/sync/services/sync-session/fake-sync-session.service";
import type { UnsentListPort } from "@repo/core/modules/sync/services/sync-unsent-list/unsent-list.port";

export class FakeUnsentListService implements UnsentListPort {
  public constructor(
    private readonly real: UnsentListPort,
    private readonly scriptFile: string,
  ) {}

  public async list(orgId: string): Promise<UnsentItemResponseDto[]> {
    const script = await readFakeSyncScript(this.scriptFile);
    return script?.unsent ?? this.real.list(orgId);
  }
}
