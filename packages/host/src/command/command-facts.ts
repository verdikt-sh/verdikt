import type { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  SESSION_PERMISSION_MODES,
  type SessionPermissionMode,
  type SessionService,
} from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import type { CallFacts } from "@repo/host/command/command-gate";
import type { PlannedCall, ReadingHost } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { oneLine } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import { audienceName } from "@repo/host/command/task-audience";
import { saveOpenInInputSchema, type Task } from "@repo/sdk";
import type { AskRule, ProcedureEffect } from "@repo/sdk/commands";

export interface ActorRights {
  readonly taskId: string | null;
  readonly label: string;
  readonly permissionMode: SessionPermissionMode;
  readonly sandboxed: boolean;
}

export interface FactsServices {
  readonly sessions: Pick<SessionService, "rightsOf" | "modes" | "forTasks">;
  readonly flows: Pick<FlowService, "standingOf" | "run">;
}

interface CallTarget {
  readonly input: unknown;
  readonly path: string;
  readonly about: PlannedCall["about"];
  readonly rights: ActorRights;
  readonly host: ReadingHost;
}

export interface FactsAround {
  readonly rights: ActorRights;
  readonly host: ReadingHost;
}

interface Held {
  readonly reason: string | null;
}

type RuleCheck = (target: CallTarget) => Promise<Held | null>;

const GOES_ON = "flow.next";
const SETS = "preference.set";
const LANES_KEPT =
  "What its lanes did not commit is kept until the task is archived";

const PERSON_RIGHTS: ActorRights = {
  taskId: null,
  label: "",
  permissionMode: "full-access",
  sandboxed: false,
};

function textAt(input: unknown, name: string): string | null {
  const value: unknown = Reflect.get(Object(input), name);
  return typeof value === "string" ? value : null;
}

function heldIf(isHeld: boolean, reason: string | null = null): Held | null {
  return isHeld ? { reason } : null;
}

function modeOf(value: unknown): SessionPermissionMode | null {
  return SESSION_PERMISSION_MODES.find((mode) => mode === value) ?? null;
}

export class CommandFacts {
  private readonly checks: Readonly<Record<AskRule, RuleCheck>> = {
    "leaves-sandbox": ({ rights }) =>
      Promise.resolve(heldIf(rights.sandboxed, "Runs outside the sandbox")),
    "wider-rights": async (target) => {
      const mode = await this.widerModeOf(target);
      return heldIf(
        mode !== null,
        target.path === SETS ? null : `Permission: ${mode ?? ""}`,
      );
    },
    "person-awaited": async (target) =>
      heldIf(
        await this.isPersonAwaited(target),
        target.path === GOES_ON ? "The flow waits for you to go on" : null,
      ),
    "removes-lanes": async ({ input }) =>
      heldIf((await this.standingOf(input))?.hasOpenLanes === true, LANES_KEPT),
    "new-audience": (target) => this.newAudienceOf(target),
    "adds-command": ({ input, host }) => this.addedCommandOf(input, host),
    "rewrites-person": ({ about }) =>
      Promise.resolve(
        heldIf(about.byHand === true, "You wrote this comment by hand"),
      ),
  };

  public constructor(private readonly services: FactsServices) {}

  public async rightsOf(actor: Actor): Promise<ActorRights> {
    if (actor.kind === "person") {
      return PERSON_RIGHTS;
    }
    if (actor.kind === "step") {
      return {
        ...PERSON_RIGHTS,
        taskId: actor.taskId,
        label: "A script step",
      };
    }
    const rights = await this.services.sessions.rightsOf(actor.sessionId);
    if (rights === null) {
      throw new CommandRefusal({
        code: "COMMAND.SESSION_ENDED",
        message: "This session has ended.",
      });
    }
    const { agentLabel: label, taskId, permissionMode, sandboxed } = rights;
    return { taskId, label, permissionMode, sandboxed };
  }

  public async of(
    { path, input, about }: PlannedCall,
    {
      effect,
      rights,
      host,
      starts,
    }: FactsAround & {
      effect: ProcedureEffect;
      starts: ReadonlyMap<string, string>;
    },
  ): Promise<CallFacts> {
    const target = { path, input, about, rights, host };
    const rules = effect.asksWhen ?? [];
    const held = await Promise.all(
      rules.map(async (rule) => {
        const found = await this.checks[rule](target);
        return found === null ? [] : [{ rule, reason: found.reason }];
      }),
    );
    const taskId =
      starts.get(textAt(input, "sessionId") ?? "") ??
      (await this.taskOf(input));
    const ownTask = rights.taskId !== null && taskId === rights.taskId;
    return {
      ownTask,
      holds: new Set(held.flat().map(({ rule }) => rule)),
      reasons: held.flat().flatMap(({ reason }) => reason ?? []),
    };
  }

  public async placesOf(
    calls: readonly PlannedCall[],
    { rights, host }: FactsAround,
  ): Promise<string[][]> {
    const found = await Promise.all(
      calls.map(async ({ input, about }) => ({
        input,
        about,
        taskId: await this.taskOf(input),
      })),
    );
    const elsewhere = found.map((one) =>
      one.taskId === null ||
      one.taskId === rights.taskId ||
      one.about.id === one.taskId
        ? null
        : { input: one.input, taskId: one.taskId },
    );
    const tasks = elsewhere.some((one) => one !== null)
      ? await liveTasks(host)
      : [];
    return Promise.all(
      elsewhere.map(async (one) =>
        one === null ? [] : this.placeIn(tasks, one),
      ),
    );
  }

  private async placeIn(
    tasks: readonly Pick<Task, "id" | "title">[],
    { input, taskId }: { input: unknown; taskId: string },
  ): Promise<string[]> {
    const standing = await this.standingOf(input);
    const task = tasks.find(({ id }) => id === taskId);
    const runId = textAt(input, "runId");
    return [
      ...(task === undefined
        ? []
        : [`Task: ${oneLine(task.title)} (${shortIdOf(taskId)})`]),
      ...(runId === null || standing === null
        ? []
        : [`Run: ${oneLine(standing.flowName)} (${shortIdOf(runId)})`]),
    ];
  }

  private async taskOf(input: unknown): Promise<string | null> {
    const taskId = textAt(input, "taskId");
    if (taskId !== null) {
      return taskId;
    }
    const sessionId = textAt(input, "sessionId");
    if (sessionId !== null) {
      return (await this.services.sessions.rightsOf(sessionId))?.taskId ?? null;
    }
    return (await this.standingOf(input))?.taskId ?? null;
  }

  private async standingOf(
    input: unknown,
  ): ReturnType<FlowService["standingOf"]> {
    const runId = textAt(input, "runId");
    if (runId !== null) {
      return this.services.flows.standingOf(runId);
    }
    const sessionId = textAt(input, "sessionId");
    const run =
      sessionId === null ? null : await this.services.flows.run(sessionId);
    return run === null ? null : this.services.flows.standingOf(run.runId);
  }

  private async isPersonAwaited({ path, input }: CallTarget): Promise<boolean> {
    if (path === GOES_ON) {
      return true;
    }
    const sessionId = textAt(input, "sessionId");
    const session =
      sessionId === null
        ? null
        : await this.services.sessions.rightsOf(sessionId);
    return (
      session?.awaitsPerson === true ||
      (await this.standingOf(input))?.waitsForPerson === true
    );
  }

  private async widerModeOf(
    target: CallTarget,
  ): Promise<SessionPermissionMode | null> {
    const { sessions } = this.services;
    let widest: SessionPermissionMode | null = null;
    for (const mode of await this.modesOf(target)) {
      if (
        sessions.modes().isWider(mode, widest ?? target.rights.permissionMode)
      ) {
        widest = mode;
      }
    }
    return widest;
  }

  private async modesOf({
    input,
    path,
    about,
  }: CallTarget): Promise<SessionPermissionMode[]> {
    const given = [
      modeOf(Reflect.get(Object(input), "permissionMode")),
      modeOf(
        Reflect.get(
          Object(Reflect.get(Object(input), "session")),
          "permissionMode",
        ),
      ),
      textAt(input, "name") === "permissionMode"
        ? modeOf(textAt(input, "value"))
        : null,
      (await this.standingOf(input))?.permissionMode ?? null,
      ...(await this.sessionModesOf(path, input)),
      ...(about.grants ?? []),
    ];
    return given.flatMap((mode) => mode ?? []);
  }

  private async sessionModesOf(
    path: string,
    input: unknown,
  ): Promise<(SessionPermissionMode | null)[]> {
    const { sessions } = this.services;
    const sessionId = textAt(input, "sessionId");
    const taskId = textAt(input, "taskId");
    const ids =
      sessionId === null && taskId !== null && path === "task.turn"
        ? ((await sessions.forTasks([taskId])).get(taskId) ?? []).map(
            ({ id }) => id,
          )
        : [sessionId];
    return Promise.all(
      ids.map(async (id) =>
        id === null
          ? null
          : ((await sessions.rightsOf(id))?.widestMode ?? null),
      ),
    );
  }

  private async newAudienceOf({
    input,
    rights,
    host,
  }: CallTarget): Promise<Held | null> {
    if (textAt(input, "name") === "currentOrganisation") {
      const { currentOrganisation } = await host.preference.get();
      const wanted = textAt(input, "value");
      return heldIf(
        wanted !== currentOrganisation,
        await this.audienceSaid(host, wanted),
      );
    }
    const orgId = textAt(input, "orgId");
    if (orgId === null) {
      return null;
    }
    const { tasks } = await host.task.list();
    return heldIf(
      tasks.find(({ id }) => id === rights.taskId)?.orgId !== orgId,
      await this.audienceSaid(host, orgId),
    );
  }

  private async audienceSaid(
    host: ReadingHost,
    orgId: string | null,
  ): Promise<string> {
    return orgId === null
      ? "Visible to: only you"
      : `Visible to: ${await audienceName(host, orgId)}`;
  }

  private async addedCommandOf(
    input: unknown,
    host: ReadingHost,
  ): Promise<Held | null> {
    const wanted = saveOpenInInputSchema.safeParse(input);
    if (!wanted.success) {
      return heldIf(true);
    }
    const { items } = await host.openIn.list();
    const known = new Set(
      items.flatMap((item) => (item.kind === "command" ? [item.command] : [])),
    );
    return heldIf(
      wanted.data.items.some(
        (item) => item.kind === "command" && !known.has(item.command),
      ),
    );
  }
}
