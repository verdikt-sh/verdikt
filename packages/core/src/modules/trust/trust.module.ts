import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { TRUST_DB } from "@repo/core/modules/trust/database/trust.tables";
import { TrustedScriptRepository } from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository";
import { TRUSTED_SCRIPT_REPOSITORY } from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository.port";
import { ApprovedTextDomainService } from "@repo/core/modules/trust/domain/services/approved-text/approved-text.domain-service";
import { FingerprintDomainService } from "@repo/core/modules/trust/domain/services/fingerprint/fingerprint.domain-service";
import { ScriptDiffDomainService } from "@repo/core/modules/trust/domain/services/script-diff/script-diff.domain-service";
import { TrustedFingerprintService } from "@repo/core/modules/trust/services/trusted-fingerprint/trusted-fingerprint.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

@Module({
  imports: [CoreDeviceStorageModule],
  providers: [
    CoreDatabaseModule.provideTables(TRUST_DB),
    CoreDeviceStorageModule.keepsTables("scripts", ["trusted_script"]),
    { provide: TRUSTED_SCRIPT_REPOSITORY, useClass: TrustedScriptRepository },
    ApprovedTextDomainService,
    FingerprintDomainService,
    ScriptDiffDomainService,
    TrustedFingerprintService,
    TrustService,
  ],
  exports: [TrustService],
})
export class CoreTrustModule {}
