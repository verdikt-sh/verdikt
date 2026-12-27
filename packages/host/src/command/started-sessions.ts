import type { SessionService } from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import type { CallPath, PlannedCall } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";

export const SESSIONS_STARTED_AT_MOST = 8;

const STARTING: ReadonlySet<CallPath> = new Set<CallPath>([
  "task.create",
  "task.changeFlow",
  "task.newFlow",
  "task.writeTool",
  "session.create",
]);

function sessionIdOf({ path, input }: PlannedCall): string | null {
  if (!STARTING.has(path)) {
    return null;
  }
  const session: unknown =
    Reflect.get(Object(input), "session") ?? Object(input);
  const id: unknown = Reflect.get(Object(session), "id");
  return typeof id === "string" ? id : null;
}

export class StartedSessions {
  private readonly firstOf = new Map<string, string>();
  private readonly startedBy = new Map<string, Set<string>>();

  public constructor(
    private readonly sessions: Pick<SessionService, "rightsOf">,
  ) {}

  public async reserve(
    actor: Actor,
    calls: readonly PlannedCall[],
  ): Promise<() => void> {
    const ids = calls.flatMap((call) => sessionIdOf(call) ?? []);
    if (actor.kind !== "session" || ids.length === 0) {
      return () => undefined;
    }
    const first = this.firstOf.get(actor.sessionId) ?? actor.sessionId;
    const started = this.startedBy.get(first) ?? new Set<string>();
    this.startedBy.set(first, started);
    const known = [...started];
    const states = await Promise.all(
      known.map(async (id) => ({
        id,
        isOff: (await this.sessions.rightsOf(id))?.isOn !== true,
      })),
    );
    for (const { id, isOff } of states) {
      if (isOff) {
        started.delete(id);
      }
    }
    if (started.size + ids.length > SESSIONS_STARTED_AT_MOST) {
      throw new CommandRefusal({
        code: "COMMAND.TOO_MANY",
        message: `${String(SESSIONS_STARTED_AT_MOST)} sessions started by an agent are already on here, its own included.`,
        help: "Turn one off first: verdikt session off <session>",
      });
    }
    for (const id of ids) {
      started.add(id);
      this.firstOf.set(id, first);
    }
    return () => {
      for (const id of ids) {
        started.delete(id);
        this.firstOf.delete(id);
      }
    };
  }
}
