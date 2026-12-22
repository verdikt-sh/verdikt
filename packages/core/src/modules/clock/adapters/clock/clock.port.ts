export const CLOCK_PORT = Symbol("CLOCK_PORT");

export interface ClockTimer {
  cancel(): void;
}

export interface ClockPort {
  now(): Date;
  timer(at: Date, fire: () => void): ClockTimer;
}
