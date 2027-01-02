import { Inject, Injectable } from "@nestjs/common";
import {
  CLOCK_PORT,
  type ClockPort,
  type ClockTimer,
} from "@repo/core/modules/clock/adapters/clock/clock.port";

@Injectable()
export class ClockService {
  public constructor(@Inject(CLOCK_PORT) private readonly clock: ClockPort) {}

  public now(): Date {
    return this.clock.now();
  }

  public elapsed(): number {
    return this.clock.elapsed();
  }

  public timeZone(): string {
    return this.clock.timeZone();
  }

  public timer(at: Date, fire: () => void): ClockTimer {
    return this.clock.timer(at, fire);
  }
}
