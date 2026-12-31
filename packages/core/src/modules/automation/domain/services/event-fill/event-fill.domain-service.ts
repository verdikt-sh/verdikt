import { Injectable } from "@nestjs/common";
import type { EventFills } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import type { FlowInput } from "@repo/core/modules/flow/domain/flow/flow.types";
import { TRIGGER_WORDS } from "@repo/core/modules/tool/domain/tool/trigger-tool.catalog";

export interface FilledByEvent {
  inputs: Record<string, string>;
  launchText: string | null;
  lacks: string[];
}

@Injectable()
export class EventFillDomainService {
  public canFill({
    secret,
    types,
  }: Pick<FlowInput, "secret" | "types">): boolean {
    return !secret && !types.includes("skill");
  }

  public filled(
    { inputs, launchText }: EventFills,
    event: TriggerEventAggregate,
  ): FilledByEvent {
    const offered = this.offeredBy(event);
    const asked = Object.entries(inputs);
    const named = [
      ...asked.map(([, field]) => field),
      ...(launchText === null ? [] : [launchText]),
    ];
    return {
      inputs: Object.fromEntries(
        asked.flatMap(([input, field]) => {
          const value = offered.get(field) ?? "";
          return value.trim() === "" ? [] : [[input, value]];
        }),
      ),
      launchText:
        launchText === null
          ? null
          : (offered.get(launchText)?.trim() ?? "") || null,
      lacks: [...new Set(named.filter((field) => !offered.has(field)))],
    };
  }

  private offeredBy({
    key,
    title,
    at,
    by,
    fields,
  }: TriggerEventAggregate): Map<string, string | null> {
    const offered = new Map([
      ...Object.entries(fields),
      [TRIGGER_WORDS.id, key],
      [TRIGGER_WORDS.title, title],
      [TRIGGER_WORDS.at, at.toISOString()],
    ]);
    if (by !== null) {
      offered.set(TRIGGER_WORDS.by, by.name ?? by.id);
    }
    return offered;
  }
}
