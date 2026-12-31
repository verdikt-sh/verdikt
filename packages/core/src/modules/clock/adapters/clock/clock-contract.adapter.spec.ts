import type { ClockPort } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { SystemClockAdapter } from "@repo/core/modules/clock/adapters/clock/system-clock.adapter";
import { afterEach, describe, expect, it, vi } from "vitest";

describe.each([
  {
    name: "SystemClockAdapter",
    create: (): ClockPort => new SystemClockAdapter(),
  },
  { name: "FakeClockAdapter", create: (): ClockPort => new FakeClockAdapter() },
])("$name", ({ create }) => {
  it("answers a valid instant that never goes back", () => {
    const clock = create();

    const first = clock.now();
    const second = clock.now();

    expect(Number.isNaN(first.getTime())).toBe(false);
    expect(second.getTime()).toBeGreaterThanOrEqual(first.getTime());
  });

  it("answers a new date each time, so a caller cannot move the clock", () => {
    const clock = create();
    const first = clock.now();

    first.setTime(0);

    expect(clock.now().getTime()).not.toBe(0);
  });

  it("counts an elapsed time that never goes back", () => {
    const clock = create();

    const first = clock.elapsed();

    expect(first).toBeGreaterThanOrEqual(0);
    expect(clock.elapsed()).toBeGreaterThanOrEqual(first);
  });

  it("answers the time zone of the computer", () => {
    expect(create().timeZone()).toBe(
      new Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });

  it("fires a timer whose instant has passed, once", async () => {
    const clock = create();
    const fire = vi.fn();

    clock.timer(new Date(clock.now().getTime() - 1000), fire);

    await vi.waitFor(() => {
      expect(fire).toHaveBeenCalledTimes(1);
    });
  });

  it("never fires a timer canceled before its instant", async () => {
    const clock = create();
    const fire = vi.fn();

    clock.timer(new Date(clock.now().getTime() + 20), fire).cancel();
    await new Promise((resolve) => setTimeout(resolve, 60));
    clock.timer(new Date(clock.now().getTime() + 60_000), () => undefined);

    expect(fire).not.toHaveBeenCalled();
  });
});

describe("SystemClockAdapter", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("counts no elapsed time when the clock of the computer jumps", () => {
    const clock = new SystemClockAdapter();
    const before = clock.elapsed();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(clock.now().getTime() + 86_400_000);

    const elapsed = clock.elapsed() - before;
    vi.useRealTimers();

    expect(elapsed).toBeLessThan(60_000);
  });

  it("keeps the time zone the process was given", () => {
    vi.stubEnv("TZ", "Asia/Tokyo");

    expect(new SystemClockAdapter().timeZone()).toBe("Asia/Tokyo");
    expect(process.env.TZ).toBe("Asia/Tokyo");
  });
});

describe("FakeClockAdapter", () => {
  it("answers the time zone it was moved to", () => {
    const clock = new FakeClockAdapter();
    clock.moveTo("Asia/Tokyo");

    expect(clock.timeZone()).toBe("Asia/Tokyo");
  });

  it("stands still until it is set or advanced", () => {
    const clock = new FakeClockAdapter(new Date("2026-03-01T08:00:00Z"));

    expect(clock.now()).toEqual(new Date("2026-03-01T08:00:00Z"));
    clock.advance(5000);
    expect(clock.now()).toEqual(new Date("2026-03-01T08:00:05Z"));
    clock.set(new Date("2027-01-01T00:00:00Z"));
    expect(clock.now()).toEqual(new Date("2027-01-01T00:00:00Z"));
  });

  it("counts as elapsed what it advances, never where it is set", () => {
    const clock = new FakeClockAdapter();

    clock.set(new Date("2027-01-01T00:00:00Z"));
    expect(clock.elapsed()).toBe(0);
    clock.advance(5000);
    expect(clock.elapsed()).toBe(5000);
  });

  it("fires a timer when it is set or advanced to the timer's instant, and not before", () => {
    const clock = new FakeClockAdapter(new Date("2026-03-01T08:00:00Z"));
    const fire = vi.fn();
    const later = vi.fn();
    clock.timer(new Date("2026-03-01T08:30:00Z"), fire);
    clock.timer(new Date("2026-03-01T09:00:00Z"), later);

    clock.advance(29 * 60_000);
    expect(fire).not.toHaveBeenCalled();
    clock.advance(60_000);
    expect(fire).toHaveBeenCalledTimes(1);
    clock.set(new Date("2026-03-01T10:00:00Z"));
    clock.advance(1000);

    expect(fire).toHaveBeenCalledTimes(1);
    expect(later).toHaveBeenCalledTimes(1);
  });
});
