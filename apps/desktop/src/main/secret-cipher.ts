import {
  HOST_SECRET_ANSWER,
  type HostSecretAnswer,
  type HostSecretRequest,
} from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import type { SafeStorage as ElectronSafeStorage } from "electron";

import type { HostSupervisor } from "./host-supervisor.js";

export type SafeStorage = Pick<
  ElectronSafeStorage,
  | "isAsyncEncryptionAvailable"
  | "encryptStringAsync"
  | "decryptStringAsync"
  | "getSelectedStorageBackend"
>;

export type SecretCipherOptions = {
  storage: SafeStorage;
  platform: NodeJS.Platform;
  logger: Logger;
  plainTextAllowed: boolean;
};

const PLAIN_TEXT_BACKEND = "basic_text";

export class SecretCipher {
  public constructor(private readonly options: SecretCipherOptions) {}

  public listen(
    host: Pick<HostSupervisor, "onSecretRequest" | "answerSecret">,
  ): void {
    host.onSecretRequest((request) => {
      void this.answer(request).then((answer) => {
        host.answerSecret(answer);
      });
    });
  }

  public async answer(request: HostSecretRequest): Promise<HostSecretAnswer> {
    return {
      type: HOST_SECRET_ANSWER,
      id: request.id,
      text: await this.run(request),
    };
  }

  private async run({
    action,
    text,
  }: HostSecretRequest): Promise<string | null> {
    const { storage, platform, logger, plainTextAllowed } = this.options;
    try {
      if (
        platform === "linux" &&
        !plainTextAllowed &&
        storage.getSelectedStorageBackend() === PLAIN_TEXT_BACKEND
      ) {
        logger.warn(
          "the keychain stores secrets in plain text, so none is kept",
          {
            action,
          },
        );
        return null;
      }
      if (!(await storage.isAsyncEncryptionAvailable())) {
        logger.warn("the keychain is unavailable", { action });
        return null;
      }
      if (action === "encrypt") {
        return (await storage.encryptStringAsync(text)).toString("base64");
      }
      const { result } = await storage.decryptStringAsync(
        Buffer.from(text, "base64"),
      );
      return result;
    } catch (error) {
      logger.warn("the keychain refused a secret", {
        action,
        reason: error instanceof Error ? error.name : typeof error,
      });
      return null;
    }
  }
}
