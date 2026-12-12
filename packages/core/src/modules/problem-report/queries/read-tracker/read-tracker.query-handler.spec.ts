import { FakeIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/fake-issue-tracker.adapter";
import { ISSUE_TRACKER_PORT } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { ReadTrackerQuery } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.query";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { bootTaskCreation } from "@repo/core/test-utils/task-creation-testing";
import { describe, expect, it } from "vitest";

describe("ReadTrackerQueryHandler", () => {
  it.each([true, false])(
    "says whether the device can create an issue: %s",
    async (signedIn) => {
      const bed = await bootTaskCreation({
        imports: [CoreSystemModule, CoreProblemReportModule],
        overrides: [
          {
            provide: ISSUE_TRACKER_PORT,
            useValue: new FakeIssueTrackerAdapter(signedIn),
          },
        ],
      });

      await expect(
        bed.queries.execute(new ReadTrackerQuery()),
      ).resolves.toEqual({ signedIn });
      await bed.module.close();
    },
  );
});
