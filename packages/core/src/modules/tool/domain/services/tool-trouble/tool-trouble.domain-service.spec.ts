import { ToolTroubleDomainService } from "@repo/core/modules/tool/domain/services/tool-trouble/tool-trouble.domain-service";
import type {
  FailedToolCall,
  ToolTroubles,
} from "@repo/core/modules/tool/domain/tool-trouble/tool-trouble.types";
import { describe, expect, it } from "vitest";

const SINCE = new Date("2026-12-20T10:30:00.000Z");

const CALL: FailedToolCall = {
  tool: "clients/find",
  at: new Date("2026-12-26T09:12:00.000Z"),
  caller: "agent",
  given: {
    values: { name: ["Nova"] },
    arguments: [],
    masked: { values: [], arguments: false },
  },
  ending: "code",
  exitCode: 1,
  failure: "No client is called Nova.\nGive the exact name.",
};

const NONE: ToolTroubles = {
  since: SINCE,
  calls: [],
  hasMoreCalls: false,
  frictions: [],
  hasMoreFrictions: false,
};

describe("ToolTroubleDomainService", () => {
  const troubles = new ToolTroubleDomainService();

  it("says when nothing went wrong", () => {
    expect(troubles.textOf(NONE)).toBe(
      [
        "No failed run since 2026-12-20T10:30Z.",
        "No friction noted since then.",
      ].join("\n"),
    );
  });

  it("lists each failed call with its caller, its values and why it failed, then the frictions", () => {
    expect(
      troubles.textOf({
        ...NONE,
        calls: [
          CALL,
          {
            ...CALL,
            tool: "stats/median",
            caller: "flow",
            given: { ...CALL.given, values: {}, arguments: ["--limit", "10"] },
            failure: null,
          },
        ],
        frictions: [
          {
            at: new Date("2026-12-25T08:00:00.000Z"),
            sentence: "clients/find\nneeds the exact name",
          },
        ],
      }),
    ).toBe(
      [
        "2 failed runs since 2026-12-20T10:30Z, the latest first:",
        "",
        "clients/find  2026-12-26T09:12Z  by an agent  exit code 1",
        '  given: name="Nova"',
        "  No client is called Nova.",
        "  Give the exact name.",
        "",
        "stats/median  2026-12-26T09:12Z  by a flow  exit code 1",
        '  given: "--limit" "10"',
        "",
        "1 friction noted by agents since then, the latest first:",
        "- 2026-12-25T08:00Z  clients/find needs the exact name",
      ].join("\n"),
    );
  });

  it("says that older ones are left out", () => {
    const text = troubles.textOf({
      ...NONE,
      calls: [CALL],
      hasMoreCalls: true,
      frictions: [{ at: SINCE, sentence: "slow" }],
      hasMoreFrictions: true,
    });

    expect(text).toContain("The 1 latest failed run since");
    expect(text).toContain("The 1 latest friction noted by agents since then");
  });

  it("cuts a long failure and long values, and says so", () => {
    const text = troubles.textOf({
      ...NONE,
      calls: [
        {
          ...CALL,
          given: { ...CALL.given, values: { name: ["n".repeat(5000)] } },
          failure: "f".repeat(5000),
        },
      ],
    });

    expect(text.length).toBeLessThan(1500);
    expect(text.match(/…/gu)).toHaveLength(2);
  });
});
