import { describe, expect, it } from "vitest";

import { archivedAutomation } from "~/__tests__/automations";
import {
  ALL_FOLDED,
  openAutomations,
  withFold,
  withNothingClosed,
} from "~/lib/archived-folds";

const REPORT = archivedAutomation({ automationId: "report", runsFound: 2 });
const TRIAGE = archivedAutomation({ automationId: "triage" });

function shown({ search = "", alone = false } = {}) {
  return { automations: [REPORT, TRIAGE], search, alone };
}

function openIn(
  folds: typeof ALL_FOLDED,
  { search = "", alone = false }: { search?: string; alone?: boolean } = {},
): string[] {
  return [...openAutomations(folds, shown({ search, alone }))];
}

describe("the folds of the archived automations", () => {
  it("folds and unfolds an automation", () => {
    const open = withFold(ALL_FOLDED, {
      automationId: "triage",
      folded: false,
      shown: shown(),
    });
    expect(openIn(open)).toEqual(["triage"]);
    expect(
      openIn(
        withFold(open, {
          automationId: "triage",
          folded: true,
          shown: shown(),
        }),
      ),
    ).toEqual([]);
  });

  it("keeps what is unfolded rather than the first one when only automations show", () => {
    expect(openIn(ALL_FOLDED, { alone: true })).toEqual(["report"]);
    const open = withFold(ALL_FOLDED, {
      automationId: "triage",
      folded: false,
      shown: shown(),
    });
    expect(openIn(open, { alone: true })).toEqual(["triage"]);
  });

  it("folds what a search unfolded, and unfolds it again for the next search", () => {
    expect(openIn(ALL_FOLDED, { search: "2026-12-24" })).toEqual(["report"]);
    const closed = withFold(ALL_FOLDED, {
      automationId: "report",
      folded: true,
      shown: shown({ search: "2026-12-24" }),
    });
    expect(openIn(closed, { search: "2026-12-24" })).toEqual([]);
    expect(openIn(withNothingClosed(closed), { search: "2026-12" })).toEqual([
      "report",
    ]);
  });

  it("brings back what was unfolded before a search folded it", () => {
    const open = withFold(ALL_FOLDED, {
      automationId: "report",
      folded: false,
      shown: shown(),
    });
    const closed = withFold(open, {
      automationId: "report",
      folded: true,
      shown: shown({ search: "2026" }),
    });
    expect(openIn(withNothingClosed(closed))).toEqual(["report"]);
  });

  it("leaves the first one unfolded when another is unfolded, then folded", () => {
    const alone = { alone: true };
    const both = withFold(ALL_FOLDED, {
      automationId: "triage",
      folded: false,
      shown: shown(alone),
    });
    expect(openIn(both, alone)).toEqual(["report", "triage"]);

    const first = withFold(both, {
      automationId: "triage",
      folded: true,
      shown: shown(alone),
    });
    expect(openIn(first, alone)).toEqual(["report"]);
  });
});
