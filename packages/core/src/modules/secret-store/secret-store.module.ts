import { type DynamicModule, Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { EncryptedFileSecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/encrypted-file-secret-store.adapter";
import { InMemorySecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/in-memory-secret-store.adapter";
import {
  SECRET_STORE_PORT,
  type SecretCipher,
  type SecretStorePort,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";

export interface SecretStoreModuleOptions {
  cipher: SecretCipher;
}

const SECRETS_FILE = "secrets.json";

@Global()
@Module({})
export class CoreSecretStoreModule {
  public static forRoot({ cipher }: SecretStoreModuleOptions): DynamicModule {
    return {
      module: CoreSecretStoreModule,
      providers: [
        {
          provide: SECRET_STORE_PORT,
          useFactory: (
            config: CoreConfigService,
            logging: LoggingService,
          ): SecretStorePort =>
            config.getAdapterMode() === "fake"
              ? new InMemorySecretStoreAdapter()
              : new EncryptedFileSecretStoreAdapter({
                  path: config.dataPath(SECRETS_FILE),
                  cipher,
                  logger: logging.child({ context: "secret-store" }),
                }),
          inject: [CoreConfigService, LoggingService],
        },
        SecretStoreService,
      ],
      exports: [SecretStoreService],
    };
  }
}
