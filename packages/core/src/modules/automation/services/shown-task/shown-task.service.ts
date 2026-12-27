import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";

export const WINDOW_BACK_MS = 5000;

@Injectable()
export class ShownTaskService implements OnModuleDestroy {
  readonly #windows = new Map<string, number>();
  readonly #leaving = new Map<string, ClockTimer>();
  #opening: ClockTimer | null = null;

  public constructor(private readonly clock: ClockService) {}

  public onModuleDestroy(): void {
    this.#opening?.cancel();
    for (const timer of this.#leaving.values()) {
      timer.cancel();
    }
  }

  public expectWindows(opened: () => void): void {
    this.#opening?.cancel();
    this.#opening = this.later(() => {
      this.#opening = null;
      opened();
    });
  }

  public isShown(taskId: string): boolean {
    return this.#opening !== null || this.#windows.has(taskId);
  }

  public shown(taskId: string): void {
    this.#leaving.get(taskId)?.cancel();
    this.#leaving.delete(taskId);
    this.#windows.set(taskId, (this.#windows.get(taskId) ?? 0) + 1);
  }

  public left(taskId: string, gone: () => void): void {
    const windows = (this.#windows.get(taskId) ?? 0) - 1;
    this.#windows.set(taskId, windows);
    if (windows > 0) {
      return;
    }
    this.#leaving.set(
      taskId,
      this.later(() => {
        this.#leaving.delete(taskId);
        this.#windows.delete(taskId);
        gone();
      }),
    );
  }

  private later(fire: () => void): ClockTimer {
    return this.clock.timer(
      new Date(this.clock.now().getTime() + WINDOW_BACK_MS),
      fire,
    );
  }
}
