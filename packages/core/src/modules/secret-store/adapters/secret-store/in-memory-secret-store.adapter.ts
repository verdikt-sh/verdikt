import { once } from "node:events";

import {
  ABSENT,
  type SecretCipher,
  type SecretName,
  type SecretRead,
  type SecretStorePort,
  type SecretWrite,
  UNREADABLE,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";

const OPEN_CIPHER: SecretCipher = {
  encrypt: (plain) => Promise.resolve(plain),
  decrypt: (cipher) => Promise.resolve(cipher),
};

const PROBE = "verdikt-keychain-probe";

export class InMemorySecretStoreAdapter implements SecretStorePort {
  private readonly kept = new Map<SecretName, string>();

  public constructor(private readonly cipher: SecretCipher = OPEN_CIPHER) {}

  public async read(name: SecretName): Promise<SecretRead> {
    const cipher = this.kept.get(name) ?? null;
    if (cipher === null) return ABSENT;
    const value = await this.cipher.decrypt(cipher);
    return value === null ? UNREADABLE : { state: "kept", value };
  }

  public async write(
    name: SecretName,
    { value, signal }: SecretWrite,
  ): Promise<boolean> {
    const cipher = await Promise.race([
      this.cipher.encrypt(value),
      once(signal, "abort").then(() => null),
    ]);
    if (cipher === null || signal.aborted) {
      return false;
    }
    this.kept.set(name, cipher);
    return true;
  }

  public forget(name: SecretName): Promise<void> {
    this.kept.delete(name);
    return Promise.resolve();
  }

  public replace(name: SecretName, write: SecretWrite): Promise<boolean> {
    return this.write(name, write);
  }

  public async canKeep(): Promise<boolean> {
    const sealed = await this.cipher.encrypt(PROBE);
    return sealed !== null && (await this.cipher.decrypt(sealed)) === PROBE;
  }
}
