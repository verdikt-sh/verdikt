import { Injectable } from "@nestjs/common";
import {
  type ReadToolResultInput,
  type ToolFields,
  ToolResultDomainService,
} from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import type { ToolOutput } from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  EVENT_WORDS,
  TRIGGER_WORDS,
} from "@repo/core/modules/tool/domain/tool/trigger-tool.catalog";
import type {
  FoundEvent,
  TriggerActor,
} from "@repo/core/modules/tool/domain/tool/trigger-tool.types";

export type ToolTriggerRead =
  | { me: string | null; events: FoundEvent[]; problem: null }
  | { me: null; events: null; problem: string };

type EventRead =
  | { event: FoundEvent; problem: null }
  | { event: null; problem: string };

type ActorRead = { by: TriggerActor | null } | null;

type Reading = Pick<ReadToolResultInput, "declared" | "mask">;

const ISO_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/u;

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null;
}

function idIn(value: unknown): string | null {
  const text =
    typeof value === "string" || typeof value === "number" ? String(value) : "";
  return text.trim() === "" ? null : text;
}

function timeIn(value: unknown): Date | null {
  const at =
    typeof value === "string" && ISO_TIME.test(value) ? new Date(value) : null;
  return at === null || Number.isNaN(at.getTime()) ? null : at;
}

@Injectable()
export class ToolTriggerAnswerDomainService {
  public constructor(private readonly results: ToolResultDomainService) {}

  public fieldsOf(outputs: readonly ToolOutput[]): ToolOutput[] {
    return outputs.filter(({ name }) => !EVENT_WORDS.includes(name));
  }

  public saysWhoActed(outputs: readonly ToolOutput[]): boolean {
    return outputs.some(({ name }) => name === TRIGGER_WORDS.by);
  }

  public read({
    printed,
    declared,
    mask,
  }: ReadToolResultInput): ToolTriggerRead {
    if (printed.isCut) {
      return this.refused(
        "It printed more than 1 MiB on stdout, so its events cannot be read.",
      );
    }
    const answer = this.results.fieldsIn(printed.text);
    if (answer === null) {
      return this.refused("It printed no JSON object on stdout.");
    }
    const { me, events: listed } = answer;
    if (!Array.isArray(listed)) {
      return this.refused("Its JSON has no list named events.");
    }
    const owner = idIn(me);
    if (owner === null && !isAbsent(me)) {
      return this.refused("`me` is one id.");
    }
    const events = new Map<string, FoundEvent>();
    const reading = { declared: this.fieldsOf(declared), mask };
    for (const [index, written] of listed.entries()) {
      const { event, problem } = this.eventIn(written, {
        number: index + 1,
        reading,
      });
      if (event === null) {
        return this.refused(problem);
      }
      if (!events.has(event.id)) {
        events.set(event.id, event);
      }
    }
    return {
      me: owner === null ? null : mask(owner),
      events: [...events.values()],
      problem: null,
    };
  }

  private eventIn(
    written: unknown,
    { number, reading }: { number: number; reading: Reading },
  ): EventRead {
    const { declared, mask } = reading;
    const event = `event ${String(number)}`;
    const sentenceStart = `Event ${String(number)}`;
    if (!this.results.isFields(written)) {
      return { event: null, problem: `${sentenceStart} is not an object.` };
    }
    const id = idIn(written.id);
    if (id === null) {
      return { event: null, problem: `${sentenceStart} has no id.` };
    }
    const title = idIn(written.title);
    if (title === null) {
      return { event: null, problem: `${sentenceStart} has no title.` };
    }
    const actor = this.actorIn(written.by, mask);
    if (actor === null) {
      return { event: null, problem: `\`by\` of ${event} has no id.` };
    }
    const at = timeIn(written.at);
    if (at === null && !isAbsent(written.at)) {
      return {
        event: null,
        problem: `\`at\` of ${event} is not an ISO time with its zone, such as 2026-01-31T09:00:00Z.`,
      };
    }
    const missing = declared
      .filter(({ name, required }) => required && !Object.hasOwn(written, name))
      .map(({ name }) => name);
    if (missing.length > 0) {
      return {
        event: null,
        problem: `${sentenceStart} did not give ${missing.join(", ")}.`,
      };
    }
    return {
      event: {
        id: mask(id),
        title: mask(title),
        at,
        by: actor.by,
        fields: this.givenIn(written, reading),
      },
      problem: null,
    };
  }

  private actorIn(value: unknown, mask: Reading["mask"]): ActorRead {
    if (isAbsent(value)) {
      return { by: null };
    }
    const written: ToolFields = this.results.isFields(value)
      ? value
      : { id: value };
    const id = idIn(written.id);
    const name = idIn(written.name);
    return id === null
      ? null
      : { by: { id: mask(id), name: name === null ? null : mask(name) } };
  }

  private givenIn(
    written: ToolFields,
    { declared, mask }: Reading,
  ): Record<string, string | null> {
    return Object.fromEntries(
      declared
        .filter(({ name }) => Object.hasOwn(written, name))
        .map(({ name }) => [name, this.results.shown(written[name], mask)]),
    );
  }

  private refused(problem: string): ToolTriggerRead {
    return { me: null, events: null, problem };
  }
}
