import {
  HOST_SECRET_ANSWER,
  HOST_SECRET_REQUEST,
  type HostSecretRequest,
} from "@repo/host/host-protocol";
import type { LogFields, Logger } from "@repo/logging/logger";
import { beforeEach, describe, expect, it } from "vitest";

import { type SafeStorage, SecretCipher } from "./secret-cipher.js";

const PLAIN = "alex@northwind.dev token";

type Entry = { level: string; message: string; fields: LogFields };

function recordingLogger(entries: Entry[]): Logger {
  const record =
    (level: string) =>
    (message: string, fields: LogFields = {}): void => {
      entries.push({ level, message, fields });
    };
  const logger: Logger = {
    trace: record("trace"),
    debug: record("debug"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    fatal: record("fatal"),
    child: () => logger,
  };
  return logger;
}

class StubStorage implements SafeStorage {
  public available = true;
  public backend: ReturnType<SafeStorage["getSelectedStorageBackend"]> =
    "gnome_libsecret";
  public refuses = false;

  public isAsyncEncryptionAvailable(): Promise<boolean> {
    return Promise.resolve(this.available);
  }

  public encryptStringAsync(plainText: string): Promise<Buffer> {
    return this.refuses
      ? Promise.reject(new Error(`could not encrypt ${plainText}`))
      : Promise.resolve(Buffer.from(`sealed:${plainText}`));
  }

  public decryptStringAsync(
    encrypted: Buffer,
  ): Promise<{ shouldReEncrypt: boolean; result: string }> {
    return this.refuses
      ? Promise.reject(new Error(`could not decrypt ${encrypted.toString()}`))
      : Promise.resolve({
          shouldReEncrypt: false,
          result: encrypted.toString().replace(/^sealed:/u, ""),
        });
  }

  public getSelectedStorageBackend(): ReturnType<
    SafeStorage["getSelectedStorageBackend"]
  > {
    return this.backend;
  }
}

function request(
  action: HostSecretRequest["action"],
  text: string,
): HostSecretRequest {
  return { type: HOST_SECRET_REQUEST, id: "request-1", action, text };
}

describe("SecretCipher", () => {
  let storage: StubStorage;
  let entries: Entry[];
  let platform: NodeJS.Platform;

  beforeEach(() => {
    storage = new StubStorage();
    entries = [];
    platform = "darwin";
  });

  function cipher(plainTextAllowed = false): SecretCipher {
    return new SecretCipher({
      storage,
      platform,
      logger: recordingLogger(entries),
      plainTextAllowed,
    });
  }

  it("encrypts with the keychain and answers base64, under the request's id", async () => {
    await expect(cipher().answer(request("encrypt", PLAIN))).resolves.toEqual({
      type: HOST_SECRET_ANSWER,
      id: "request-1",
      text: Buffer.from(`sealed:${PLAIN}`).toString("base64"),
    });
  });

  it("decrypts what it encrypted", async () => {
    const sealed = await cipher().answer(request("encrypt", PLAIN));

    await expect(
      cipher().answer(request("decrypt", sealed.text ?? "")),
    ).resolves.toMatchObject({ text: PLAIN });
  });

  it("answers nothing while the keychain is unavailable", async () => {
    storage.available = false;

    await expect(
      cipher().answer(request("encrypt", PLAIN)),
    ).resolves.toMatchObject({ text: null });
  });

  it.each(["encrypt", "decrypt"] as const)(
    "answers nothing when the keychain refuses to %s, even after saying it was available",
    async (action) => {
      storage.refuses = true;

      await expect(
        cipher().answer(
          request(action, Buffer.from(`sealed:${PLAIN}`).toString("base64")),
        ),
      ).resolves.toMatchObject({ text: null });
    },
  );

  it("keeps nothing on Linux when the keychain would store it in plain text", async () => {
    platform = "linux";
    storage.backend = "basic_text";

    await expect(
      cipher().answer(request("encrypt", PLAIN)),
    ).resolves.toMatchObject({ text: null });
  });

  it("keeps a secret in plain text on Linux only for a launch under test, as macOS tests keep it in the mock keychain", async () => {
    platform = "linux";
    storage.backend = "basic_text";

    await expect(
      cipher(true).answer(request("encrypt", PLAIN)),
    ).resolves.not.toMatchObject({ text: null });
  });

  it("reads the backend only on Linux", async () => {
    storage.backend = "basic_text";

    await expect(
      cipher().answer(request("encrypt", PLAIN)),
    ).resolves.not.toMatchObject({ text: null });
  });

  it("never writes a secret to its log", async () => {
    storage.refuses = true;
    await cipher().answer(request("encrypt", PLAIN));
    storage.refuses = false;
    storage.available = false;
    await cipher().answer(request("decrypt", PLAIN));

    expect(entries.map(({ message }) => message)).toEqual([
      "the keychain refused a secret",
      "the keychain is unavailable",
    ]);
    expect(JSON.stringify(entries)).not.toContain("alex@northwind.dev");
  });
});
