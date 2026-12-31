import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  FrictionsStored,
  FrictionUpload,
  PutFrictionsRefusal,
  ServerAnswer,
  ServerFrictionsPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { frictionsReportInputSchema } from "@repo/server-contract/frictions.contract";

export class FakeFrictionShelf implements ServerFrictionsPort {
  private readonly held = new Set<string>();

  public constructor(
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
  ) {}

  public async report(
    session: SessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<ServerAnswer<FrictionsStored, PutFrictionsRefusal>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { script, account } = granted;
    const orgId = script.organisationId;
    const owner = memberIdOf(account.email);
    if (!frictionsReportInputSchema.safeParse({ frictions }).success) {
      return { ok: false, failure: "refused", reason: "invalid" };
    }
    const fresh = new Set(
      frictions
        .map(({ id }) => JSON.stringify([orgId, owner, id]))
        .filter((key) => !this.held.has(key)),
    );
    for (const key of fresh) this.held.add(key);
    return { ok: true, value: { stored: fresh.size } };
  }
}
