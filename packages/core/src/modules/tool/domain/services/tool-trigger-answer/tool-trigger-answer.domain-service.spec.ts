import { ToolResultDomainService } from "@repo/core/modules/tool/domain/services/tool-result/tool-result.domain-service";
import { ToolTriggerAnswerDomainService } from "@repo/core/modules/tool/domain/services/tool-trigger-answer/tool-trigger-answer.domain-service";
import type { ToolOutput } from "@repo/core/modules/tool/domain/tool/tool.types";
import { secretMaskOf } from "@repo/core/test-utils/flow-secret-testing";
import { describe, expect, it } from "vitest";

const service = new ToolTriggerAnswerDomainService(
  new ToolResultDomainService(),
);
const KEY = 'tok"en-planted\n4417';
const { maskText } = secretMaskOf([{ name: "API_KEY", value: KEY }]);

function declared(name: string, required = true): ToolOutput {
  return { name, type: "text", required };
}

function readText(text: string, outputs: ToolOutput[] = []) {
  return service.read({
    printed: { text, isCut: false },
    declared: outputs,
    mask: maskText,
  });
}

function read(answer: unknown, outputs: ToolOutput[] = []) {
  return readText(JSON.stringify(answer), outputs);
}

function problemOf(answer: unknown, outputs: ToolOutput[] = []) {
  const { problem } = read(answer, outputs);
  return problem;
}

describe("ToolTriggerAnswerDomainService", () => {
  it("reads each event, with who acted and the fields the header names", () => {
    expect(
      read(
        {
          me: "u1",
          events: [
            {
              id: "e1",
              title: "Ready",
              at: "2026-03-01T10:00:00+02:00",
              by: { id: "u2", name: "Ada" },
              url: "https://example.com/1",
              tags: ["a", 1],
              ignored: "x",
            },
          ],
        },
        [declared("url"), declared("tags"), declared("by")],
      ),
    ).toEqual({
      me: "u1",
      events: [
        {
          id: "e1",
          title: "Ready",
          at: new Date("2026-03-01T08:00:00Z"),
          by: { id: "u2", name: "Ada" },
          fields: { url: "https://example.com/1", tags: '["a",1]' },
        },
      ],
      problem: null,
    });
  });

  it("asks for an id and a title alone", () => {
    expect(read({ events: [{ id: "e1", title: "Ready" }] })).toEqual({
      me: null,
      events: [{ id: "e1", title: "Ready", at: null, by: null, fields: {} }],
      problem: null,
    });
    expect(read({ events: [] })).toEqual({
      me: null,
      events: [],
      problem: null,
    });
  });

  it("takes a plain id for who acted, and keeps every digit of a number", () => {
    expect(
      readText(
        '{"me": 7, "events": [{"id": 12345678901234567890, "title": "T", "by": 7}]}',
      ),
    ).toMatchObject({
      me: "7",
      events: [{ id: "12345678901234567890", by: { id: "7", name: null } }],
    });
  });

  it("gives an event listed twice once", () => {
    const { events } = read({
      events: [
        { id: "e1", title: "First" },
        { id: "e1", title: "Again" },
        { id: "e2", title: "Other" },
      ],
    });

    expect(events?.map(({ title }) => title)).toEqual(["First", "Other"]);
  });

  it("hides a secret wherever it is, and cuts nothing", () => {
    const long = `${"a".repeat(200 * 1024)}${KEY}`;
    const answer = read(
      {
        me: KEY,
        events: [
          { id: KEY, title: KEY, by: { id: KEY, name: KEY }, text: long },
        ],
      },
      [declared("text")],
    );

    expect(JSON.stringify(answer)).not.toContain("en-planted");
    expect(answer.events?.[0]?.fields.text).toBe(
      `${"a".repeat(200 * 1024)}•••• API_KEY`,
    );
    expect(answer.me).toBe(answer.events?.[0]?.by?.id);
  });

  it("refuses an answer that was cut, even one that still reads as JSON", () => {
    expect(
      service.read({
        printed: { text: '{"events": []}', isCut: true },
        declared: [],
        mask: maskText,
      }).problem,
    ).toBe(
      "It printed more than 1 MiB on stdout, so its events cannot be read.",
    );
  });

  it.each([
    ["", "It printed no JSON object on stdout."],
    ["[]", "It printed no JSON object on stdout."],
    ["{", "It printed no JSON object on stdout."],
    ["{}", "Its JSON has no list named events."],
    ['{"events": {}}', "Its JSON has no list named events."],
    ['{"events": [], "me": {}}', "`me` is one id."],
  ])("refuses %s", (text, problem) => {
    expect(readText(text)).toEqual({ me: null, events: null, problem });
  });

  it.each([
    ["text", "Event 2 is not an object."],
    [{ title: "T" }, "Event 2 has no id."],
    [{ id: " ", title: "T" }, "Event 2 has no id."],
    [{ id: "e2" }, "Event 2 has no title."],
    [{ id: "e2", title: "T", by: {} }, "`by` of event 2 has no id."],
    [
      { id: "e2", title: "T", at: "2026-03-01T10:00:00" },
      "`at` of event 2 is not an ISO time with its zone, such as 2026-01-31T09:00:00Z.",
    ],
    [
      { id: "e2", title: "T", at: 1_767_225_600 },
      "`at` of event 2 is not an ISO time with its zone, such as 2026-01-31T09:00:00Z.",
    ],
  ])("refuses the whole answer when an event is %j", (event, problem) => {
    expect(problemOf({ events: [{ id: "e1", title: "T" }, event] })).toBe(
      problem,
    );
  });

  it("asks each event for the outputs the header names, but for who acted", () => {
    const events = [{ id: "e1", title: "T" }];

    expect(problemOf({ events }, [declared("url")])).toBe(
      "Event 1 did not give url.",
    );
    expect(problemOf({ events }, [declared("url", false)])).toBeNull();
    expect(problemOf({ events }, [declared("by"), declared("at")])).toBeNull();
  });
});
