import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import type { PtyScreen } from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";

export interface HeldOutput {
  texts: string[];
  exited: boolean;
}

type Taken = (snapshot: string, held: HeldOutput) => void;

interface Taking {
  held: HeldOutput;
  tail: string;
  taken: Taken;
}

export class PtySnapshot {
  private held: HeldOutput | null = null;

  public constructor(private readonly screen: PtyScreen) {}

  public get running(): boolean {
    return this.held !== null;
  }

  public hold(text: string): void {
    this.held?.texts.push(text);
  }

  public holdExit(): void {
    if (this.held !== null) {
      this.held.exited = true;
    }
  }

  public take(tail: string, taken: Taken): void {
    const held: HeldOutput = { texts: [], exited: false };
    this.held = held;
    this.screen.write("", () => {
      void this.serialize({ held, tail, taken });
    });
  }

  public drop(): HeldOutput | null {
    const { held } = this;
    this.held = null;
    return held;
  }

  private async serialize({ held, tail, taken }: Taking): Promise<void> {
    if (this.held !== held) {
      return;
    }
    const parts: string[] = [];
    const iterator = this.screen.snapshot();
    for (
      let step = iterator.next();
      step.done !== true;
      step = iterator.next()
    ) {
      parts.push(step.value);
      await eventLoopTurn();
      if (this.held !== held) {
        return;
      }
    }
    this.held = null;
    taken(`${parts.join("")}${tail}`, held);
  }
}
