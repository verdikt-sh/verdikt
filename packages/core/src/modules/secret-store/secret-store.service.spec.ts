import type {
  SecretName,
  SecretRead,
  SecretStorePort,
  SecretWrite,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class SlowStore implements SecretStorePort {
  public reads: PromiseWithResolvers<SecretRead>[] = [];
  public writes: (PromiseWithResolvers<boolean> & { signal: AbortSignal })[] =
    [];
  public forgotten: SecretName[] = [];
  public probes: PromiseWithResolvers<boolean>[] = [];

  public read(): Promise<SecretRead> {
    const read = Promise.withResolvers<SecretRead>();
    this.reads.push(read);
    return read.promise;
  }

  public write(_name: SecretName, { signal }: SecretWrite): Promise<boolean> {
    const write = Promise.withResolvers<boolean>();
    this.writes.push({ ...write, signal });
    return write.promise;
  }

  public forget(name: SecretName): Promise<void> {
    this.forgotten.push(name);
    return Promise.resolve();
  }

  public replace(name: SecretName, write: SecretWrite): Promise<boolean> {
    return this.write(name, write);
  }

  public canKeep(): Promise<boolean> {
    const probe = Promise.withResolvers<boolean>();
    this.probes.push(probe);
    return probe.promise;
  }
}

const KEPT: SecretRead = { state: "kept", value: "kept" };

const UNREADABLE: SecretRead = { state: "unreadable" };

describe("SecretStoreService", () => {
  let store: SlowStore;
  let service: SecretStoreService;

  beforeEach(() => {
    vi.useFakeTimers();
    store = new SlowStore();
    service = new SecretStoreService(store);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers what the store reads", async () => {
    const got = service.get("server-session");
    store.reads[0]?.resolve(KEPT);

    await expect(got).resolves.toEqual(KEPT);
  });

  it("answers unreadable at 2 s, then hands the late answer to the next read", async () => {
    const got = service.get("server-session");
    let answered = false;
    void got.then(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(got).resolves.toEqual(UNREADABLE);

    store.reads[0]?.resolve(KEPT);
    await vi.advanceTimersByTimeAsync(0);

    await expect(service.get("server-session")).resolves.toEqual(KEPT);
    expect(store.reads).toHaveLength(1);
  });

  it("asks the store once while a read is still on its way", async () => {
    const first = service.get("server-session");
    const second = service.get("server-session");
    store.reads[0]?.resolve(KEPT);

    await expect(Promise.all([first, second])).resolves.toEqual([KEPT, KEPT]);
    expect(store.reads).toHaveLength(1);
  });

  it("drops a late answer once the secret was forgotten", async () => {
    const got = service.get("server-session");
    await vi.advanceTimersByTimeAsync(2000);
    await got;
    await service.forget("server-session");
    store.reads[0]?.resolve(KEPT);
    await vi.advanceTimersByTimeAsync(0);

    const next = service.get("server-session");
    store.reads[1]?.resolve({ state: "absent" });

    await expect(next).resolves.toEqual({ state: "absent" });
    expect(store.forgotten).toEqual(["server-session"]);
  });

  it("answers that the secret is kept once the store wrote it", async () => {
    const set = service.set("server-session", "value");
    store.writes[0]?.resolve(true);

    await expect(set).resolves.toBe(true);
  });

  it("abandons the write at 10 s, and answers that nothing was kept once the store gave it up", async () => {
    const set = service.set("server-session", "value");

    let answered = false;
    void set.then(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(9999);
    expect(answered).toBe(false);
    expect(store.writes[0]?.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.writes[0]?.signal.aborted).toBe(true);
    expect(answered).toBe(false);
    store.writes[0]?.resolve(false);

    await expect(set).resolves.toBe(false);
  });

  it("answers that the secret is kept when the store had already written it at 10 s", async () => {
    const set = service.set("server-session", "value");
    await vi.advanceTimersByTimeAsync(10_000);
    store.writes[0]?.resolve(true);

    await expect(set).resolves.toBe(true);
  });

  it("answers that nothing was kept when the store fails", async () => {
    const set = service.set("server-session", "value");
    store.writes[0]?.reject(new Error("disk full"));

    await expect(set).resolves.toBe(false);
  });

  it("answers unreadable when the store fails to read", async () => {
    const got = service.get("server-session");
    store.reads[0]?.reject(new Error("disk gone"));

    await expect(got).resolves.toEqual(UNREADABLE);
  });

  it("hands no unreadable late answer to the next read, and reads again", async () => {
    const got = service.get("server-session");
    await vi.advanceTimersByTimeAsync(2000);
    await got;
    store.reads[0]?.resolve(UNREADABLE);
    await vi.advanceTimersByTimeAsync(0);

    const next = service.get("server-session");
    store.reads[1]?.resolve(KEPT);

    await expect(next).resolves.toEqual(KEPT);
  });

  it.each([true, false])(
    "answers whether the keychain can keep a secret (%s)",
    async (answer) => {
      const asked = service.canKeep();
      store.probes[0]?.resolve(answer);

      await expect(asked).resolves.toBe(answer);
    },
  );

  it("answers that the keychain cannot keep a secret when it fails or stays silent for 10 s", async () => {
    const failed = service.canKeep();
    store.probes[0]?.reject(new Error("no keychain"));
    await expect(failed).resolves.toBe(false);

    const silent = service.canKeep();
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(silent).resolves.toBe(false);
  });

  it("says a secret is lost when the keychain works and still does not decrypt it", async () => {
    const asked = service.isLost("flow:secrets");
    store.probes[0]?.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    store.reads[0]?.resolve(UNREADABLE);

    await expect(asked).resolves.toBe(true);
  });

  it("does not say a secret is lost when the keychain decrypts it now", async () => {
    const asked = service.isLost("flow:secrets");
    store.probes[0]?.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    store.reads[0]?.resolve(KEPT);

    await expect(asked).resolves.toBe(false);
  });

  it("does not say a secret is lost while the keychain refuses, or stays silent for 2 s", async () => {
    const refused = service.isLost("flow:secrets");
    store.probes[0]?.resolve(false);
    await expect(refused).resolves.toBe(false);

    const silent = service.isLost("flow:secrets");
    store.probes[1]?.resolve(true);
    await vi.advanceTimersByTimeAsync(2000);

    await expect(silent).resolves.toBe(false);
  });
});
