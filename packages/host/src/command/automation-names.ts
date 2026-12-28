import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal, notFound } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { objectNamed } from "@repo/host/command/object-names";
import type { Automation, AutomationDetail, Occurrence } from "@repo/sdk";

export const AUTOMATIONS = "verdikt automation list";
export const RUNS_A_PAGE = 50;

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

  public async held(word: string): Promise<{
    automation: Automation;
    occurrence: Occurrence;
  }> {
    const automation = await this.find(word);
    const { occurrences } = await this.at.host.automation.occurrences({
      automationId: automation.id,
      after: null,
      limit: RUNS_A_PAGE,
    });
    const occurrence = [...automation.runs, ...occurrences].find(
      ({ status }) => status === "held",
    );
    if (occurrence === undefined) {
      throw new CommandRefusal({
        code: "COMMAND.NO_HELD_RUN",
        message: `No run of ${quoted(automation.name)} waits to start.`,
        help: `verdikt automation runs ${shellWord(automation.name)}`,
      });
    }
    return { automation, occurrence };
  }
}
