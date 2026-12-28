import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { BuildBrowserUrlQuery } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.query";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { bootTaskCreation } from "@repo/core/test-utils/task-creation-testing";
import { expect, it } from "vitest";

it("gives the address of GitHub's form, filled with the report", async () => {
  const bed = await bootTaskCreation({
    imports: [CoreSystemModule, CoreProblemReportModule],
  });

  await expect(
    bed.queries.execute(
      new BuildBrowserUrlQuery({
        title: "It broke",
        type: "Bug",
        writer: null,
        sections: [{ kind: "words", text: "It broke." }],
      }),
    ),
  ).resolves.toEqual({
    url: "https://github.com/verdikt-sh/verdikt/issues/new?template=bug.yml&title=It+broke&what-happened=It+broke.&logs=%3C%21--+verdikt%3Afrom-app+--%3E",
    overflow: null,
    pasteUnder: null,
  });
  await bed.module.close();
});
