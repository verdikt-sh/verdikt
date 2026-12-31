import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";

const TURNS_ABOVE_ANY_EXCHANGE = 50;

export async function portsSettled(): Promise<void> {
  for (let turn = 0; turn < TURNS_ABOVE_ANY_EXCHANGE; turn += 1) {
    await eventLoopTurn();
  }
}
