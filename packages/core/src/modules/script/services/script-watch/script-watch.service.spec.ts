import { ScriptLogDomainService } from "@repo/core/modules/script/domain/services/script-log/script-log.domain-service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { secretMaskOf } from "@repo/core/test-utils/flow-secret-testing";
import { describe, expect, it } from "vitest";

const KEY = "task:launch";
const encoder = new TextEncoder();
const PLANTED = "planted-secret-value-9931";

const UNMASKED = secretMaskOf([]);

describe("ScriptWatchService", () => {
  it("holds one live run per key, from starting to running to its end", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );

    expect(watch.begin(KEY)).toBe(true);
    expect(watch.begin(KEY)).toBe(false);
    expect(watch.status(KEY)).toBe("starting");
    const woken = watch.changed(KEY);
    watch.run(KEY);
    await woken;
    watch.take(KEY, { stream: "out", bytes: encoder.encode("one\ntw") });

    expect(watch.lines(KEY, 0)).toEqual({
      status: "running",
      lines: [{ n: 0, stream: "out", text: "one" }],
      dropped: 0,
      next: 1,
    });
    expect(watch.close(KEY)).toEqual({
      lines: [
        { n: 0, stream: "out", text: "one" },
        { n: 1, stream: "out", text: "tw" },
      ],
      dropped: 0,
    });
    const ended = watch.changed(KEY);
    watch.end(KEY);
    await ended;
    expect(watch.status(KEY)).toBeNull();
  });

  it("ignores what comes for a run no longer live", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );

    watch.run(KEY);
    watch.take(KEY, { stream: "out", bytes: encoder.encode("late\n") });
    watch.end(KEY);

    expect(watch.lines(KEY, 0)).toBeNull();
    expect(watch.close(KEY)).toEqual({ lines: [], dropped: 0 });
    await expect(watch.changed(KEY)).resolves.toBeUndefined();
  });

  it("stops the run under way and gives its end, and resolves at once when no run is under way", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );
    await expect(watch.stop(KEY)).resolves.toBeUndefined();
    await expect(watch.ended(KEY)).resolves.toBeUndefined();
    watch.begin(KEY);
    let ended = false;

    const stopping = (async () => {
      await watch.stop(KEY);
      ended = true;
    })();
    await Promise.resolve();

    expect(watch.stopped(KEY)).toBe(true);
    expect(ended).toBe(false);
    watch.end(KEY);
    await stopping;
    expect(ended).toBe(true);
  });

  it("holds a run nothing stops or waits for until it is resumed", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );

    expect(watch.hold(KEY)).toBe(true);
    expect(watch.hold(KEY)).toBe(false);
    expect(watch.begin(KEY)).toBe(false);
    expect(watch.status(KEY)).toBe("starting");
    await watch.stop(KEY);
    await watch.ended(KEY);
    expect(watch.stopped(KEY)).toBe(false);

    watch.resume(KEY);
    let ended = false;
    const waiting = (async () => {
      await watch.ended(KEY);
      ended = true;
    })();
    void watch.stop(KEY);
    await Promise.resolve();

    expect(watch.stopped(KEY)).toBe(true);
    expect(ended).toBe(false);
    watch.end(KEY);
    await waiting;
    expect(ended).toBe(true);
  });

  it("settles once the run is no longer live, even while it is held, and at once without a run", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );
    await watch.settled(KEY);

    watch.hold(KEY);
    let settled = false;
    const waiting = (async () => {
      await watch.settled(KEY);
      settled = true;
    })();
    await Promise.resolve();

    expect(settled).toBe(false);
    watch.resume(KEY);
    await Promise.resolve();
    expect(settled).toBe(false);
    watch.end(KEY);
    await waiting;
    expect(settled).toBe(true);
  });

  it("resolves a begun taken before the key opens, once, by begin or by hold", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );
    const { signal } = new AbortController();
    const seen: string[] = [];

    const first = watch.begun(KEY, signal).then(() => seen.push("first"));
    const same = watch.begun(KEY, signal).then(() => seen.push("same"));
    await Promise.resolve();
    expect(seen).toEqual([]);

    watch.begin(KEY);
    await Promise.all([first, same]);
    expect(seen).toEqual(["first", "same"]);
    expect(watch.opens(KEY)).toBe(1);

    const next = watch.begun(KEY, signal).then(() => seen.push("next"));
    expect(watch.begin(KEY)).toBe(false);
    watch.end(KEY);
    await Promise.resolve();
    expect(seen).toEqual(["first", "same"]);

    watch.hold(KEY);
    await next;
    expect(seen).toEqual(["first", "same", "next"]);
    expect(watch.opens(KEY)).toBe(2);
    expect(Reflect.get(watch, "opening")).toEqual(new Map());
  });

  it("settles a begun when its signal aborts, and keeps no waiter for the key", async () => {
    const watch = new ScriptWatchService(
      new ScriptLogDomainService(),
      UNMASKED,
    );
    const stop = new AbortController();
    const kept = new AbortController();
    const seen: string[] = [];

    const stopped = watch
      .begun(KEY, stop.signal)
      .then(() => seen.push("stopped"));
    const waiting = watch.begun(KEY, kept.signal).then(() => seen.push("kept"));
    stop.abort();
    await stopped;
    expect(seen).toEqual(["stopped"]);

    watch.begin(KEY);
    await waiting;
    expect(seen).toEqual(["stopped", "kept"]);

    const late = watch.begun(KEY, stop.signal).then(() => seen.push("late"));
    await late;
    expect(seen).toEqual(["stopped", "kept", "late"]);
    expect(Reflect.get(watch, "opening")).toEqual(new Map());
  });

  it("masks a secret in every line it keeps, in its plain, base64 and URL forms", () => {
    const masks = secretMaskOf([{ name: "PLANTED_TOKEN", value: PLANTED }]);
    const watch = new ScriptWatchService(new ScriptLogDomainService(), masks);
    watch.begin(KEY);
    watch.run(KEY);

    watch.take(KEY, {
      stream: "out",
      bytes: encoder.encode(
        `token=${PLANTED}\n${Buffer.from(PLANTED).toString("base64")}\n${encodeURIComponent(`a&${PLANTED}`)}\n`,
      ),
    });
    const log = JSON.stringify(watch.close(KEY));

    expect(log).not.toContain(PLANTED);
    expect(log).not.toContain(Buffer.from(PLANTED).toString("base64"));
    expect(log).toContain("token=•••• PLANTED_TOKEN");
  });
});
