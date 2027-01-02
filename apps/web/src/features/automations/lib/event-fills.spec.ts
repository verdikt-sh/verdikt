import type { FlowInput } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  defaultFillsOf,
  eventFieldsOf,
} from "~/features/automations/lib/event-fills";

const PLAIN: FlowInput = {
  name: "title",
  types: ["text"],
  required: true,
  default: null,
  label: null,
  description: null,
  options: [],
  many: false,
  min: null,
  max: null,
  suggests: false,
  strict: false,
  secret: false,
  items: null,
  budget: null,
};

const FIELDS = eventFieldsOf({
  saysWhoActed: false,
  fields: [
    { name: "ticket", type: "text", required: true },
    { name: "due_date", type: "text", required: false },
  ],
});

function input(name: string, more: Partial<FlowInput> = {}): FlowInput {
  return { ...PLAIN, name, ...more };
}

function fillsFor(...inputs: FlowInput[]) {
  return defaultFillsOf({ launchAsk: "inputs", inputs }, FIELDS);
}

describe("eventFieldsOf", () => {
  it("offers what every event has, then what the tool adds", () => {
    expect(FIELDS).toEqual([
      { name: "title", label: "Title" },
      { name: "ticket", label: "Ticket" },
      { name: "due_date", label: "Due date" },
      { name: "at", label: "When" },
      { name: "id", label: "Id of the event" },
    ]);
  });

  it("offers who did it when the tool says so", () => {
    expect(eventFieldsOf({ saysWhoActed: true, fields: [] })).toContainEqual({
      name: "by",
      label: "Who did it",
    });
  });
});

describe("defaultFillsOf", () => {
  it("fills the launch text with the title", () => {
    expect(defaultFillsOf({ launchAsk: "text", inputs: [] }, FIELDS)).toEqual({
      ":text": "title",
    });
  });

  it("fills an input with the field of the same name, however it is written", () => {
    expect(fillsFor(input("title"), input("ticket"), input("dueDate"))).toEqual(
      { title: "title", ticket: "ticket", dueDate: "due_date" },
    );
  });

  it("gives the title to the first text input when none is named after it", () => {
    expect(
      fillsFor(
        input("team", { types: ["choice"], options: ["api"] }),
        input("ticket"),
        input("subject", { types: ["prompt"] }),
        input("details"),
      ),
    ).toEqual({ ticket: "ticket", subject: "title" });
  });

  it("leaves an input with a value of its own alone, unless the names agree", () => {
    expect(
      fillsFor(
        input("tone", { default: "short" }),
        input("ticket", { default: "none" }),
      ),
    ).toEqual({ ticket: "ticket" });
  });

  it("never fills a secret nor a skill", () => {
    expect(
      fillsFor(
        input("ticket", { secret: true }),
        input("title", { types: ["skill"] }),
      ),
    ).toEqual({});
  });
});
