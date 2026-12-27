import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";

export class EventLoopPace {
  private since = performance.now();
  private turns: Promise<void> = Promise.resolve();

  public constructor(private readonly longestMs: number) {}

  public async breathe(): Promise<void> {
    if (performance.now() - this.since < this.longestMs) {
      return;
    }
    this.turns = this.turns.then(eventLoopTurn);
    await this.turns;
    this.since = performance.now();
  }
}
