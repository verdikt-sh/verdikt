import type {
  ClockPort,
  ClockTimer,
} from "@repo/core/modules/clock/adapters/clock/clock.port";

export const FAKE_CLOCK_START = new Date("2026-01-01T00:00:00.000Z");

interface FakeTimer {
  at: number;
  fire: () => void;
}

export class FakeClockAdapter implements ClockPort {
  #current: number;
  #elapsed = 0;
  #timers = new Set<FakeTimer>();
  #timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

  public constructor(start: Date = FAKE_CLOCK_START) {
    this.#current = start.getTime();
  }

  public now(): Date {
    return new Date(this.#current);
  }

  public elapsed(): number {
    return this.#elapsed;
  }

  public timeZone(): string {
    return this.#timeZone;
  }

  public moveTo(timeZone: string): void {
    this.#timeZone = timeZone;
  }

  public timer(at: Date, fire: () => void): ClockTimer {
    const timer = { at: at.getTime(), fire };
    this.#timers.add(timer);
    if (timer.at <= this.#current) {
      queueMicrotask(() => {
        this.fires(timer);
      });
    }
    return {
      cancel: () => {
        this.#timers.delete(timer);
      },
    };
  }

  public set(at: Date): void {
    this.#current = at.getTime();
    this.firesDue();
  }

  public advance(ms: number): void {
    this.#current += ms;
    this.#elapsed += ms;
    this.firesDue();
  }

  private firesDue(): void {
    for (const timer of Array.from(this.#timers)) {
      if (timer.at <= this.#current) {
        this.fires(timer);
      }
    }
  }

  private fires(timer: FakeTimer): void {
    if (this.#timers.delete(timer)) {
      timer.fire();
    }
  }
}
