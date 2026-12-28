import { type Actor, actorKeyOf } from "@repo/host/command/actor";
import { CommandRefusal } from "@repo/host/command/command-refusal";

export const COMMANDS_AT_ONCE = 8;
const QUEUED_AT_MOST = 500;

export const WAITS_AT_MOST: Readonly<Record<Actor["kind"], number>> = {
  person: 64,
  session: 8,
  step: 8,
};

export interface CommandSeat {
  readonly waits: () => void;
  readonly leave: () => void;
}

interface Room {
  running: number;
  waiting: number;
  readonly queue: (() => void)[];
}

function tooMany(message: string): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.TOO_MANY",
    message,
    help: "Wait for one of them to end.",
  });
}

export class CommandLimits {
  private readonly rooms = new Map<string, Room>();

  public async enter(actor: Actor, signal: AbortSignal): Promise<CommandSeat> {
    const key = actorKeyOf(actor);
    const room = this.rooms.get(key) ?? { running: 0, waiting: 0, queue: [] };
    this.rooms.set(key, room);
    if (room.running >= COMMANDS_AT_ONCE) {
      await this.turnIn(room, signal);
    } else {
      room.running += 1;
    }
    return this.seatIn(room, { key, atMost: WAITS_AT_MOST[actor.kind] });
  }

  private turnIn(room: Room, signal: AbortSignal): Promise<void> {
    if (room.queue.length >= QUEUED_AT_MOST) {
      throw tooMany(
        `${String(QUEUED_AT_MOST)} commands already wait their turn.`,
      );
    }
    return new Promise((resolve, reject) => {
      const enter = (): void => {
        signal.removeEventListener("abort", left);
        resolve();
      };
      const left = (): void => {
        room.queue.splice(room.queue.indexOf(enter), 1);
        reject(new DOMException("The caller left the queue.", "AbortError"));
      };
      if (signal.aborted) {
        reject(new DOMException("The caller left.", "AbortError"));
        return;
      }
      signal.addEventListener("abort", left, { once: true });
      room.queue.push(enter);
    });
  }

  private seatIn(
    room: Room,
    { key, atMost }: { key: string; atMost: number },
  ): CommandSeat {
    let state: "running" | "waiting" | "left" = "running";
    const free = (): void => {
      const next = room.queue.shift();
      if (next === undefined) {
        room.running -= 1;
      } else {
        next();
      }
    };
    return {
      waits: () => {
        if (state !== "running") {
          return;
        }
        if (room.waiting >= atMost) {
          throw tooMany(
            `${String(atMost)} commands already wait or follow something.`,
          );
        }
        state = "waiting";
        room.waiting += 1;
        free();
      },
      leave: () => {
        if (state === "running") {
          free();
        } else if (state === "waiting") {
          room.waiting -= 1;
        }
        state = "left";
        if (room.running + room.waiting + room.queue.length === 0) {
          this.rooms.delete(key);
        }
      },
    };
  }
}
