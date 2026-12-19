import { OutputStateDomainService } from "@repo/core/modules/script/domain/services/output-state/output-state.domain-service";
import { describe, expect, it } from "vitest";

const states = new OutputStateDomainService();

describe("OutputStateDomainService", () => {
  it("reads the label, state, tone, checks and rows a refresh: script prints", () => {
    expect(
      states.parsed(
        JSON.stringify({
          label: "#482",
          state: "open",
          tone: "warn",
          checks: { passed: 12, running: 1, failed: 1 },
          rows: [
            { label: "build", value: "passed", tone: "ok" },
            { label: "e2e" },
          ],
        }),
      ),
    ).toEqual({
      label: "#482",
      state: "open",
      tone: "warn",
      checks: { passed: 12, running: 1, failed: 1 },
      rows: [
        { label: "build", value: "passed", tone: "ok" },
        { label: "e2e", value: null, tone: null },
      ],
    });
  });

  it("ignores the fields it does not know, and reads a missing or unknown tone as neutral", () => {
    expect(
      states.parsed(
        JSON.stringify({ label: "merged", tone: "purple", colour: "#f0f" }),
      ),
    ).toEqual({
      label: "merged",
      state: null,
      tone: "neutral",
      checks: null,
      rows: [],
    });
  });

  it("drops checks that are not three counts, and rows without a label", () => {
    expect(
      states.parsed(
        JSON.stringify({
          label: "#482",
          checks: { passed: 2, running: -1, failed: 0 },
          rows: [{ value: "x" }, "build", { label: "lint", tone: "loud" }],
        }),
      ),
    ).toMatchObject({
      checks: null,
      rows: [{ label: "lint", value: null, tone: null }],
    });
  });

  it("refuses what is not a JSON object with a label", () => {
    expect(states.parsed("not json")).toBeNull();
    expect(states.parsed("[]")).toBeNull();
    expect(states.parsed(JSON.stringify({ state: "open" }))).toBeNull();
    expect(states.parsed(JSON.stringify({ label: "  " }))).toBeNull();
  });
});
