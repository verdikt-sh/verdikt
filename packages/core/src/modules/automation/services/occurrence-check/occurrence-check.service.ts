import { Inject, Injectable } from "@nestjs/common";
import { titleOf } from "@repo/core/libs/text/title";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import {
  type AutomationCheck,
  AutomationCheckService,
} from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import {
  FlowService,
  type ShownFlowTrust,
  type ShownTool,
} from "@repo/core/modules/flow/flow.service";
import { automationRunTitle } from "@repo/sdk/automation-title";

export interface ShownScript {
  root: string;
  script: string;
  fingerprint: string;
}

export interface ShownToApprove {
  scripts: readonly ShownScript[];
  tools: readonly ShownTool[];
  flowTrusts: readonly ShownFlowTrust[];
}

interface TrustInput {
  automation: AutomationAggregate;
  shown: ShownToApprove;
}

@Injectable()
export class OccurrenceCheckService {
  public constructor(
    @Inject(TRIGGER_EVENT_REPOSITORY)
    private readonly events: TriggerEventRepositoryPort,
    private readonly checks: AutomationCheckService,
    private readonly flows: FlowService,
  ) {}

  public async of(
    { eventId }: OccurrenceAggregate,
    automation: AutomationAggregate,
  ): Promise<AutomationCheck> {
    const event = eventId === null ? null : await this.events.getById(eventId);
    return eventId !== null && event === null
      ? { kind: "unfit" }
      : this.checks.of(automation, {
          repo: await this.checks.repoOf(automation.repo.id),
          event,
        });
  }

  public async trust(
    held: OccurrenceAggregate,
    { automation, shown }: TrustInput,
  ): Promise<void> {
    const check = await this.of(held, automation);
    if (check.kind !== "held" || check.ask === null) {
      return;
    }
    const questions = check.questions.filter((question) =>
      shown.scripts.some(
        ({ root, script, fingerprint }) =>
          root === question.root &&
          script === question.script &&
          fingerprint === question.fingerprint,
      ),
    );
    const tools = check.tools.filter((tool) =>
      shown.tools.some(
        ({ name, fingerprint }) =>
          name === tool.name && fingerprint === tool.fingerprint,
      ),
    );
    const flowTrusts = check.flowTrusts.filter((trust) =>
      shown.flowTrusts.some(
        ({ flow, fingerprint }) =>
          flow === trust.flow && fingerprint === trust.fingerprint,
      ),
    );
    if (questions.length + tools.length + flowTrusts.length > 0) {
      await this.flows.trust({ ...check.ask, questions, tools, flowTrusts });
    }
  }

  public async titleOf({
    eventId,
    automationName,
    namedAt,
  }: OccurrenceAggregate): Promise<string> {
    const event = eventId === null ? null : await this.events.getById(eventId);
    return (
      titleOf(event?.title ?? "") || automationRunTitle(automationName, namedAt)
    );
  }
}
