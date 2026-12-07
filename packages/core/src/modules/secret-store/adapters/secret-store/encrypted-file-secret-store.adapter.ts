import { once } from "node:events";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  ABSENT,
  type SecretCipher,
  type SecretName,
  type SecretRead,
  type SecretStorePort,
  type SecretWrite,
  UNREADABLE,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { z } from "zod";

const FILE_VERSION = 1;

const PROBE = "verdikt-keychain-probe";

const fileSchema = z.object({
  version: z.literal(FILE_VERSION),
  secrets: z.record(z.string(), z.string()),
});

type Secrets = Record<string, string>;

export interface EncryptedFileSecretStoreOptions {
  path: string;
  cipher: SecretCipher;
  logger: Pick<LoggerPort, "warn">;
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "ENOENT";
}

export class EncryptedFileSecretStoreAdapter implements SecretStorePort {
  private writing: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly options: EncryptedFileSecretStoreOptions,
  ) {}

  public async read(name: SecretName): Promise<SecretRead> {
    const secrets = await this.readFile();
    const cipher = secrets?.[name] ?? null;
    if (cipher === null) {
      return ABSENT;
    }
    const value = await this.options.cipher.decrypt(cipher);
    return value === null ? UNREADABLE : { state: "kept", value };
  }

  public async write(
    name: SecretName,
    { value, signal }: SecretWrite,
  ): Promise<boolean> {
    const cipher = await Promise.race([
      this.options.cipher.encrypt(value),
      once(signal, "abort").then(() => null),
    ]);
    if (cipher === null) {
      return false;
    }
    return this.update((secrets) => ({ ...secrets, [name]: cipher }), signal);
  }

  public async forget(name: SecretName): Promise<void> {
    await this.update(
      (secrets) =>
        Object.fromEntries(
          Object.entries(secrets).filter(([kept]) => kept !== name),
        ),
      null,
    );
  }

  public async canKeep(): Promise<boolean> {
    const { cipher } = this.options;
    const sealed = await cipher.encrypt(PROBE);
    return sealed !== null && (await cipher.decrypt(sealed)) === PROBE;
  }

  private update(
    change: (secrets: Secrets) => Secrets,
    signal: AbortSignal | null,
  ): Promise<boolean> {
    const done = this.writing.then(async () => {
      const secrets = change((await this.readFile()) ?? {});
      if (signal?.aborted === true) {
        return false;
      }
      await this.writeFile(secrets);
      return true;
    });
    this.writing = done.catch(() => null);
    return done;
  }

  private async readFile(): Promise<Secrets | null> {
    let text: string;
    try {
      text = await readFile(this.options.path, "utf8");
    } catch (error) {
      if (!isMissingFile(error)) {
        await this.setAside("the secrets file could not be read");
      }
      return null;
    }
    try {
      const parsed = fileSchema.safeParse(JSON.parse(text));
      if (parsed.success) {
        return parsed.data.secrets;
      }
    } catch {
      await this.setAside("the secrets file is not JSON");
      return null;
    }
    await this.setAside("the secrets file has an unknown shape");
    return null;
  }

  private async writeFile(secrets: Secrets): Promise<void> {
    const { path } = this.options;
    if (Object.keys(secrets).length === 0) {
      await rm(path, { force: true });
      return;
    }
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${String(process.pid)}.tmp`;
    await writeFile(
      temporary,
      JSON.stringify({ version: FILE_VERSION, secrets }),
      { mode: 0o600 },
    );
    await rename(temporary, path);
  }

  private async setAside(reason: string): Promise<void> {
    this.options.logger.warn(reason, { file: "secrets.json" });
    try {
      await rename(this.options.path, `${this.options.path}.unreadable`);
    } catch {
      return;
    }
  }
}
