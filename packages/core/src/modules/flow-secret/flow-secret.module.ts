import { join } from "node:path";

import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  ENV_FILE_PORT,
  type EnvFilePort,
} from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";
import { InMemoryEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/in-memory-env-file.adapter";
import { NodeEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/node-env-file.adapter";
import { InMemorySecretFileAdapter } from "@repo/core/modules/flow-secret/adapters/secret-file/in-memory-secret-file.adapter";
import { NodeSecretFileAdapter } from "@repo/core/modules/flow-secret/adapters/secret-file/node-secret-file.adapter";
import {
  SECRET_FILE_PORT,
  type SecretFilePort,
} from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import { DeleteSecretCommandHandler } from "@repo/core/modules/flow-secret/commands/delete-secret/delete-secret.command-handler";
import { KeepSecretsInFileCommandHandler } from "@repo/core/modules/flow-secret/commands/keep-secrets-in-file/keep-secrets-in-file.command-handler";
import { SetSecretCommandHandler } from "@repo/core/modules/flow-secret/commands/set-secret/set-secret.command-handler";
import { SecretMaskDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowRunInputsService,
  RUN_INPUTS_FILE_PORT,
} from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
import { KeptInputsService } from "@repo/core/modules/flow-secret/services/kept-inputs/kept-inputs.service";
import { SecretLookupService } from "@repo/core/modules/flow-secret/services/secret-lookup/secret-lookup.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import { SecretShelfHoldService } from "@repo/core/modules/flow-secret/services/secret-shelf-hold/secret-shelf-hold.service";
import { SecretShelfKeepService } from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";
import { SecretShelfTextService } from "@repo/core/modules/flow-secret/services/secret-shelf-text/secret-shelf-text.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";

const SECRETS_FILE = ["verdikt", "secrets.env"] as const;
const RUN_INPUTS_FILE = ["verdikt", "flow-run-inputs.json"] as const;

@Module({
  imports: [CorePreferenceModule],
  providers: [
    {
      provide: SECRET_FILE_PORT,
      useFactory: (config: CoreConfigService): SecretFilePort =>
        config.getAdapterMode() === "fake"
          ? new InMemorySecretFileAdapter()
          : new NodeSecretFileAdapter(
              join(config.getUserConfigDir(), ...SECRETS_FILE),
            ),
      inject: [CoreConfigService],
    },
    {
      provide: RUN_INPUTS_FILE_PORT,
      useFactory: (config: CoreConfigService): SecretFilePort =>
        config.getAdapterMode() === "fake"
          ? new InMemorySecretFileAdapter(
              "/fake/home/.config/verdikt/flow-run-inputs.json",
            )
          : new NodeSecretFileAdapter(
              join(config.getUserConfigDir(), ...RUN_INPUTS_FILE),
            ),
      inject: [CoreConfigService],
    },
    {
      provide: ENV_FILE_PORT,
      useFactory: (config: CoreConfigService): EnvFilePort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryEnvFileAdapter()
          : new NodeEnvFileAdapter(),
      inject: [CoreConfigService],
    },
    SecretMaskDomainService,
    SecretShelfDomainService,
    SecretShelfTextService,
    SecretShelfKeepService,
    SecretShelfHoldService,
    SecretMaskService,
    SecretLookupService,
    FlowSecretService,
    FlowRunInputsService,
    KeptInputsService,
    SetSecretCommandHandler,
    DeleteSecretCommandHandler,
    KeepSecretsInFileCommandHandler,
  ],
  exports: [FlowSecretService],
})
export class CoreFlowSecretModule {}
