import type { OutputAt, RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal, notFound } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { objectNamed } from "@repo/host/command/object-names";
import type { Automation, AutomationDetail, Occurrence } from "@repo/sdk";

export const AUTOMATIONS = "verdikt automation list";
export const RUNS_A_PAGE = 50;

export interface WaitingRun {
  readonly automation: Automation;
  readonly occurrence: Occurrence;
}

export class AutomationNames {
  public constructor(private readonly at: Pick<RunnerPlace, "host">) {}

  public async every(): Promise<Automation[]> {
    const { host } = this.at;
    const { connections } = await host.server.get();
    const lists = await Promise.all(
      [null, ...connections.map(({ orgId }) => orgId)].map((orgId) =>
        host.automation.list({ orgId }),
      ),
    );
    const every = lists.flatMap(({ automations }) => automations);
    return [...new Map(every.map((one) => [one.id, one])).values()];
  }

  public async find(word: string): Promise<Automation> {
    return objectNamed(word, {
      kind: "automation",
      list: AUTOMATIONS,
      objects: (await this.every()).map((one) => ({ ...one, title: one.name })),
    });
  }

  public async detail(word: string): Promise<AutomationDetail> {
    const { id, name } = await this.find(word);
    const { automation } = await this.at.host.automation.get({ id });
    if (automation === null) {
      throw notFound(`The automation ${quoted(name)} is gone.`, AUTOMATIONS);
    }
    return automation;
  }

  public async held(word: string): Promise<WaitingRun> {
    const automation = await this.find(word);
    return this.waitingOr(automation, await this.heldOf(automation));
  }

  public async waiting(word: string): Promise<WaitingRun> {
    const automation = await this.find(word);
    return this.waitingOr(
      automation,
      (await this.heldOf(automation)) ?? (await this.nextQueuedOf(automation)),
    );
  }

  private async heldOf({ id, runs }: Automation): Promise<Occurrence | null> {
    const { occurrences } = await this.at.host.automation.occurrences({
      automationId: id,
      after: null,
      limit: RUNS_A_PAGE,
    });
    return (
      [...runs, ...occurrences].find(({ status }) => status === "held") ?? null
    );
  }

  private async nextQueuedOf({
    id,
    reading,
  }: Automation): Promise<Occurrence | null> {
    const queued: Occurrence[] = [];
    let after: OutputAt<"automation.occurrences">["next"] = null;
    do {
      const page: OutputAt<"automation.occurrences"> =
        await this.at.host.automation.occurrences({
          automationId: id,
          after,
          limit: RUNS_A_PAGE,
        });
      queued.push(
        ...page.occurrences.filter(({ status }) => status === "queued"),
      );
      after = page.next;
    } while (after !== null && queued.length < (reading?.queued ?? 0));
    const [next = null] = queued.toSorted((one, other) => {
      const [at, otherAt] = [one, other].map(({ event }) => event?.at ?? "");
      return (at ?? "") < (otherAt ?? "") ? -1 : 1;
    });
    return next;
  }

  private waitingOr(
    automation: Automation,
    occurrence: Occurrence | null,
  ): WaitingRun {
    if (occurrence === null) {
      throw new CommandRefusal({
        code: "COMMAND.NO_HELD_RUN",
        message: `No run of ${quoted(automation.name)} waits to start.`,
        help: `verdikt automation runs ${shellWord(automation.name)}`,
      });
    }
    return { automation, occurrence };
  }
}
