import { Inject, Injectable } from "@nestjs/common";
import {
  TRUST_DB,
  type TrustDb,
} from "@repo/core/modules/trust/database/trust.tables";

export interface TrustedFingerprint {
  script: string;
  fingerprint: string;
}

@Injectable()
export class TrustedFingerprintService {
  public constructor(@Inject(TRUST_DB) private readonly db: TrustDb) {}

  public ofRoot(root: string): Promise<TrustedFingerprint[]> {
    return this.db
      .selectFrom("trusted_script")
      .select(["script", "fingerprint"])
      .where("root", "=", root)
      .execute();
  }
}
