import { CommandBus } from "@nestjs/cqrs";
import { FakeIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/fake-issue-tracker.adapter";
import { ISSUE_TRACKER_PORT } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import { CreateIssueCommand } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.command";
import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { bootTaskCreation } from "@repo/core/test-utils/task-creation-testing";
import { expect, it } from "vitest";

it("creates the issue with the text the user reviewed, changed in nothing", async () => {
  const tracker = new FakeIssueTrackerAdapter();
  const bed = await bootTaskCreation({
    imports: [CoreSystemModule, CoreProblemReportModule],
    overrides: [{ provide: ISSUE_TRACKER_PORT, useValue: tracker }],
  });

  await expect(
    bed.module.get(CommandBus).execute(
      new CreateIssueCommand({
        title: "It broke on alexs-mbp",
        type: "Bug",
        writer: null,
        sections: [
          {
            kind: "words",
            text: "alexs-mbp  broke.",
          },
        ],
      }),
    ),
  ).resolves.toEqual({
    number: 1,
    url: "https://github.com/verdikt-sh/verdikt/issues/1",
  });

  expect(tracker.created).toEqual([
    {
      title: "It broke on alexs-mbp",
      body: "### What happened\n\nalexs-mbp  broke.\n\n<!-- verdikt:from-app -->\n",
    },
  ]);
  await bed.module.close();
});
