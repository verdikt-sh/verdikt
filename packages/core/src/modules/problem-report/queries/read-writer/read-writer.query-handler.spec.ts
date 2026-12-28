import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { ReadWriterQuery } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.query";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { bootTaskCreation } from "@repo/core/test-utils/task-creation-testing";
import { describe, expect, it, vi } from "vitest";

describe("ReadWriterQueryHandler", () => {
  it("names the agent that writes a report, and none once it is not installed", async () => {
    const bed = await bootTaskCreation({
      imports: [CoreSystemModule, CoreProblemReportModule],
    });

    await expect(bed.queries.execute(new ReadWriterQuery())).resolves.toEqual({
      agent: "claude",
    });

    vi.spyOn(bed.claudeCode, "locate").mockResolvedValue(null);
    await expect(bed.queries.execute(new ReadWriterQuery())).resolves.toEqual({
      agent: null,
    });
    await bed.module.close();
  });
});
