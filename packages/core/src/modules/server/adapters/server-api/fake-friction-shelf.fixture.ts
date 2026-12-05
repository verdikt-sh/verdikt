import type {
  FrictionsStored,
  FrictionUpload,
  PutFrictionsRefusal,
  ServerAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { frictionsReportInputSchema } from "@repo/server-contract/frictions.contract";

export interface FrictionShelfOwner {
  orgId: string | null;
  owner: string;
}

export class FakeFrictionShelf {
  private readonly held = new Set<string>();

  public put(
    { orgId, owner }: FrictionShelfOwner,
    frictions: readonly FrictionUpload[],
  ): ServerAnswer<FrictionsStored, PutFrictionsRefusal> {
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
