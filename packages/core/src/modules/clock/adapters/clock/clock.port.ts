export const CLOCK_PORT = Symbol("CLOCK_PORT");

export interface ClockTimer {
  cancel(): void;
}

export interface ClockPort {
  now(): Date;
  elapsed(): number;
  timeZone(): string;
  timer(at: Date, fire: () => void): ClockTimer;
}
