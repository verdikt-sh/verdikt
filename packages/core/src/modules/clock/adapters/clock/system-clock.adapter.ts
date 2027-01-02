import type {
  ClockPort,
  ClockTimer,
} from "@repo/core/modules/clock/adapters/clock/clock.port";

const LONGEST_TIMEOUT_MS = 2_147_483_647;
const TIME_ZONE_FRESH_MS = 1000;

export class SystemClockAdapter implements ClockPort {
  #zone: { name: string; readAt: number } | null = null;

  public now(): Date {
    return new Date();
  }

  public elapsed(): number {
    return performance.now();
  }

  public timeZone(): string {
    const at = performance.now();
    if (this.#zone === null || at - this.#zone.readAt > TIME_ZONE_FRESH_MS) {
      this.makesNodeReadTheZoneAgain();
      this.#zone = {
        name: new Intl.DateTimeFormat().resolvedOptions().timeZone,
        readAt: at,
      };
    }
    return this.#zone.name;
  }

  public timer(at: Date, fire: () => void): ClockTimer {
    let handle: NodeJS.Timeout | null = null;
    const arm = (): void => {
      const left = at.getTime() - Date.now();
      handle = setTimeout(
        left > LONGEST_TIMEOUT_MS ? arm : fire,
        Math.min(Math.max(left, 0), LONGEST_TIMEOUT_MS),
      );
      handle.unref();
    };
    arm();
    return {
      cancel: () => {
        if (handle !== null) {
          clearTimeout(handle);
        }
      },
    };
  }

  private makesNodeReadTheZoneAgain(): void {
    if (process.env.TZ === undefined) {
      delete process.env.TZ;
    }
  }
}
