import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EncryptedFileSecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/encrypted-file-secret-store.adapter";
import { InMemorySecretStoreAdapter } from "@repo/core/modules/secret-store/adapters/secret-store/in-memory-secret-store.adapter";
import type {
  SecretCipher,
  SecretStorePort,
  SecretWrite,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SESSION =
  '{"v":1,"value":{"token":"t0k3n","email":"alex@northwind.dev"}}';

const KEPT = { state: "kept", value: SESSION };

const ABSENT = { state: "absent" };

class StubCipher implements SecretCipher {
  public calls = 0;

  public constructor(public answers = true) {}

  public gate: PromiseWithResolvers<void> | null = null;

  public async encrypt(plain: string): Promise<string | null> {
    this.calls += 1;
    await this.gate?.promise;
    return this.answers
      ? Buffer.from(`sealed:${plain}`).toString("base64")
      : null;
  }

  public decrypt(cipher: string): Promise<string | null> {
    this.calls += 1;
    return Promise.resolve(
      this.answers
        ? Buffer.from(cipher, "base64")
            .toString()
            .replace(/^sealed:/u, "")
        : null,
    );
  }
}

type Created = { store: SecretStorePort; cipher: StubCipher };

function kept(value: string): SecretWrite {
  return { value, signal: new AbortController().signal };
}

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "verdikt-secret-store-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function onDisk(): Created {
  const cipher = new StubCipher();
  return {
    cipher,
    store: new EncryptedFileSecretStoreAdapter({
      path: join(directory, "secrets.json"),
      cipher,
      logger: new FakeLoggerAdapter(),
    }),
  };
}

function inMemory(): Created {
  const cipher = new StubCipher();
  return { cipher, store: new InMemorySecretStoreAdapter(cipher) };
}

describe.each([
  { name: "EncryptedFileSecretStoreAdapter", create: onDisk },
  { name: "InMemorySecretStoreAdapter", create: inMemory },
])("$name keeps the secret store port's contract", ({ create }) => {
  it("reads back the secret it keeps", async () => {
    const { store } = create();

    await expect(store.write("server-session", kept(SESSION))).resolves.toBe(
      true,
    );

    await expect(store.read("server-session")).resolves.toEqual(KEPT);
  });

  it("reads the secret as absent once it is forgotten", async () => {
    const { store } = create();
    await store.write("server-session", kept(SESSION));

    await store.forget("server-session");

    await expect(store.read("server-session")).resolves.toEqual(ABSENT);
  });

  it("reads the secret as absent, without asking the keychain, when none was kept", async () => {
    const { store, cipher } = create();

    await expect(store.read("server-session")).resolves.toEqual(ABSENT);
    expect(cipher.calls).toBe(0);
  });

  it("keeps nothing when the keychain does not answer", async () => {
    const { store, cipher } = create();
    cipher.answers = false;

    await expect(store.write("server-session", kept(SESSION))).resolves.toBe(
      false,
    );
    cipher.answers = true;
    await expect(store.read("server-session")).resolves.toEqual(ABSENT);
  });

  it("keeps nothing from a write abandoned before the keychain answered, even once it answers", async () => {
    const { store, cipher } = create();
    cipher.gate = Promise.withResolvers<void>();
    const abandon = new AbortController();
    const written = store.write("server-session", {
      value: SESSION,
      signal: abandon.signal,
    });

    abandon.abort();

    await expect(written).resolves.toBe(false);
    cipher.gate.resolve();
    await cipher.gate.promise;
    await expect(store.read("server-session")).resolves.toEqual(ABSENT);
  });

  it("keeps a later write over one abandoned before it", async () => {
    const { store, cipher } = create();
    const late = Promise.withResolvers<void>();
    cipher.gate = late;
    const abandon = new AbortController();
    const abandoned = store.write("server-session", {
      value: "abandoned",
      signal: abandon.signal,
    });
    abandon.abort();
    await abandoned;
    cipher.gate = null;

    await expect(store.write("server-session", kept(SESSION))).resolves.toBe(
      true,
    );
    late.resolve();
    await late.promise;

    await expect(store.read("server-session")).resolves.toEqual(KEPT);
  });

  it("says it can keep a secret, without keeping one, when the keychain answers", async () => {
    const { store } = create();

    await expect(store.canKeep()).resolves.toBe(true);

    await expect(store.read("server-session")).resolves.toEqual(ABSENT);
    expect(await readdir(directory)).toEqual([]);
  });

  it("says it cannot keep a secret when the keychain does not answer", async () => {
    const { store, cipher } = create();
    cipher.answers = false;

    await expect(store.canKeep()).resolves.toBe(false);
  });

  it("reads the secret as unreadable, and keeps it, while the keychain does not answer", async () => {
    const { store, cipher } = create();
    await store.write("server-session", kept(SESSION));
    cipher.answers = false;

    await expect(store.read("server-session")).resolves.toEqual({
      state: "unreadable",
    });
    cipher.answers = true;
    await expect(store.read("server-session")).resolves.toEqual(KEPT);
  });

  it("replaces a secret with the next one, and leaves the others alone", async () => {
    const { store } = create();
    await store.write("flow:secrets", kept("lost"));
    await store.write("server-session", kept(SESSION));

    await expect(store.replace("flow:secrets", kept("again"))).resolves.toBe(
      true,
    );

    await expect(store.read("flow:secrets")).resolves.toEqual({
      state: "kept",
      value: "again",
    });
    await expect(store.read("server-session")).resolves.toEqual(KEPT);
  });

  it("still keeps the old secret when the keychain does not encrypt the next one", async () => {
    const { store, cipher } = create();
    await store.write("server-session", kept(SESSION));
    cipher.answers = false;

    await expect(store.replace("server-session", kept("again"))).resolves.toBe(
      false,
    );

    cipher.answers = true;
    await expect(store.read("server-session")).resolves.toEqual(KEPT);
  });
});

function path(): string {
  return join(directory, "secrets.json");
}

describe("EncryptedFileSecretStoreAdapter", () => {
  it("writes a file only its owner reads, holding no secret in clear", async () => {
    const { store } = onDisk();

    await store.write("server-session", kept(SESSION));

    const file = await stat(path());
    expect(file.mode & 0o777).toBe(0o600);
    const text = await readFile(path(), "utf8");
    expect(text).not.toContain("t0k3n");
    expect(text).not.toContain("alex@northwind.dev");
    expect(await readdir(directory)).toEqual(["secrets.json"]);
  });

  it("finds the secret a previous launch kept", async () => {
    await onDisk().store.write("server-session", kept(SESSION));

    await expect(onDisk().store.read("server-session")).resolves.toEqual(KEPT);
  });

  it.each([
    ["text that is not JSON", "not json"],
    ["JSON of another shape", JSON.stringify({ version: 9, secrets: [] })],
  ])(
    "sets aside a file holding %s, and reads the secret as absent",
    async (_name, text) => {
      await writeFile(path(), text);
      const logger = new FakeLoggerAdapter();
      const store = new EncryptedFileSecretStoreAdapter({
        path: path(),
        cipher: new StubCipher(),
        logger,
      });

      await expect(store.read("server-session")).resolves.toEqual(ABSENT);

      expect(await readdir(directory)).toEqual(["secrets.json.unreadable"]);
      await expect(readFile(`${path()}.unreadable`, "utf8")).resolves.toBe(
        text,
      );
      expect(logger.messages("warn")).toHaveLength(1);
    },
  );

  it("sets aside what stands where the file should be when it cannot be read", async () => {
    await mkdir(path());
    const store = new EncryptedFileSecretStoreAdapter({
      path: path(),
      cipher: new StubCipher(),
      logger: new FakeLoggerAdapter(),
    });

    await expect(store.read("server-session")).resolves.toEqual(ABSENT);

    expect(await readdir(directory)).toEqual(["secrets.json.unreadable"]);
  });

  it("writes no file for a write abandoned before the keychain answered", async () => {
    const { store, cipher } = onDisk();
    cipher.gate = Promise.withResolvers<void>();
    const abandon = new AbortController();
    const written = store.write("server-session", {
      value: SESSION,
      signal: abandon.signal,
    });
    abandon.abort();
    await written;
    cipher.gate.resolve();
    await cipher.gate.promise;
    await store.read("server-session");

    expect(await readdir(directory)).toEqual([]);
  });

  it("sets each secret it replaces aside in the file, still encrypted, over no earlier one", async () => {
    const { store, cipher } = onDisk();
    await store.write("flow:secrets", kept("first"));

    await store.replace("flow:secrets", kept("second"));
    await store.replace("flow:secrets", kept("third"));

    expect(JSON.parse(await readFile(path(), "utf8"))).toEqual({
      version: 1,
      secrets: {
        "flow:secrets": await cipher.encrypt("third"),
        "flow:secrets.unreadable": await cipher.encrypt("first"),
        "flow:secrets.unreadable-2": await cipher.encrypt("second"),
      },
    });
  });

  it("removes the file once it keeps no secret", async () => {
    const { store } = onDisk();
    await store.write("server-session", kept(SESSION));

    await store.forget("server-session");

    expect(await readdir(directory)).toEqual([]);
  });
});
