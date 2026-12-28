import type { INestApplicationContext } from "@nestjs/common";
import { CLAUDE_CODE_PORT } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import { FakeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { FakeIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/fake-issue-tracker.adapter";
import { ISSUE_TRACKER_PORT } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";

export interface FakeReporting {
  claude: FakeClaudeCodeAdapter;
  tracker: FakeIssueTrackerAdapter;
}

export function fakeReportingOf(app: INestApplicationContext): FakeReporting {
  const claude = app.get<symbol, unknown>(CLAUDE_CODE_PORT, { strict: false });
  const tracker = app.get<symbol, unknown>(ISSUE_TRACKER_PORT, {
    strict: false,
  });
  if (
    !(claude instanceof FakeClaudeCodeAdapter) ||
    !(tracker instanceof FakeIssueTrackerAdapter)
  ) {
    throw new TypeError("the app does not run the fakes a report needs");
  }
  return { claude, tracker };
}
