import type {
  ClockPort,
  ClockTimer,
} from "@repo/core/modules/clock/adapters/clock/clock.port";

const LONGEST_TIMEOUT_MS = 2_147_483_647;

export class SystemClockAdapter implements ClockPort {
  public now(): Date {
    return new Date();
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
}
