import { EventFillDomainService } from "@repo/core/modules/automation/domain/services/event-fill/event-fill.domain-service";
import { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import type { FlowInput } from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const AT = new Date("2027-01-04T06:00:00.000Z");

function eventOf(
  given: Partial<Pick<TriggerEventAggregate, "by" | "fields">> = {},
): TriggerEventAggregate {
  return TriggerEventAggregate.find({
    id: "event",
    automationId: "automation",
    key: "AB-1",
    title: "Broken login",
    at: AT,
    by: { id: "u1", name: "Ana" },
    fields: { url: "https://example.test/1", team: null },
    state: "counted",
    foundAt: AT,
    ...given,
  });
}

function input(given: Partial<FlowInput>): FlowInput {
  return {
    name: "ticket",
    types: ["text"],
    secret: false,
    ...given,
  } as FlowInput;
}

describe("EventFillDomainService", () => {
  const fills = new EventFillDomainService();

  it("gives each input the field of the event it takes, and names those the event filled", () => {
    expect(
      fills.filled(
        {
          inputs: {
            ticket: "id",
            about: "title",
            when: "at",
            who: "by",
            link: "url",
            team: "team",
          },
          launchText: null,
        },
        eventOf(),
      ),
    ).toEqual({
      inputs: {
        ticket: "AB-1",
        about: "Broken login",
        when: "2027-01-04T06:00:00.000Z",
        who: "Ana",
        link: "https://example.test/1",
      },
      launchText: null,
      lacks: [],
    });
  });

  it("gives the launch text, and the id of who acted when they have no name", () => {
    expect(
      fills.filled(
        { inputs: {}, launchText: "by" },
        eventOf({ by: { id: "u1", name: null } }),
      ),
    ).toEqual({ inputs: {}, launchText: "u1", lacks: [] });
  });

  it("names the fields the event does not have, and takes no word of the language for one", () => {
    expect(
      fills.filled(
        {
          inputs: { a: "gone", b: "constructor", c: "by" },
          launchText: "nope",
        },
        eventOf({ by: null }),
      ),
    ).toEqual({
      inputs: {},
      launchText: null,
      lacks: ["gone", "constructor", "by", "nope"],
    });
  });

  it("lets no event fill a secret, nor an input that picks a skill", () => {
    expect(fills.canFill(input({}))).toBe(true);
    expect(fills.canFill(input({ secret: true }))).toBe(false);
    expect(fills.canFill(input({ types: ["text", "skill"] }))).toBe(false);
  });
});
