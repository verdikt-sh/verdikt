import { writeFileSync } from "node:fs";

import { test } from "@playwright/test";
import {
  CLAUDE_PRINT_ENV,
  type ClaudePrintScenario,
  type ClaudeReportScenario,
  type ClaudeTitleScenario,
  type ProbeStart,
  probeStartsIn,
  type ReportStart,
  reportStartsIn,
  type TitleStart,
  titleStartsIn,
} from "@repo/host/test/claude-print";

import { fakeClaude } from "./fake-claude.js";

export type { ClaudePrintModel } from "@repo/host/test/claude-print";

function scenarioFile(): string {
  return test.info().outputPath("claude-print.json");
}

function probeStateFile(): string {
  return test.info().outputPath("probes.ndjson");
}

export function fakeClaudeModels(
  scenario: ClaudePrintScenario | null,
): Record<string, string> {
  if (scenario !== null) {
    writeFileSync(scenarioFile(), JSON.stringify(scenario));
  }
  return {
    ...fakeClaude(),
    [CLAUDE_PRINT_ENV.scenario]: scenario === null ? "" : scenarioFile(),
    [CLAUDE_PRINT_ENV.state]: probeStateFile(),
  };
}

export function probeStarts(): ProbeStart[] {
  return probeStartsIn(probeStateFile());
}

export function fakeClaudePrints(
  scenario: ClaudeTitleScenario | ClaudeReportScenario,
): Record<string, string> {
  writeFileSync(scenarioFile(), JSON.stringify(scenario));
  return {
    ...fakeClaude(),
    [CLAUDE_PRINT_ENV.scenario]: scenarioFile(),
    [CLAUDE_PRINT_ENV.state]: probeStateFile(),
  };
}

export function titleStarts(): TitleStart[] {
  return titleStartsIn(probeStateFile());
}

export function reportStarts(): ReportStart[] {
  return reportStartsIn(probeStateFile());
}
