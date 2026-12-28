import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { DraftReportQuery } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.query";
import { ServerService } from "@repo/core/modules/server/server.service";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("DraftReportQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation({
      imports: [CoreSystemModule, CoreProblemReportModule],
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("drafts the words as they are, without what is private in them", async () => {
    const draft = await bed.queries.execute(
      new DraftReportQuery({
        words: "It  broke on alexs-mbp, realy.\n- twice",
        diagnostics: "```text\nVersions\n```\n",
      }),
    );

    expect(draft).toEqual({
      title: "It  broke on [device], realy",
      type: "Bug",
      writer: null,
      sections: [
        {
          kind: "words",
          author: "user",
          headings: {
            Bug: "What happened",
            Feature: "What you are trying to do",
          },
          note: null,
          text: "It  broke on [device], realy.\n- twice",
        },
        {
          kind: "diagnostics",
          author: "verdikt",
          headings: { Bug: "Diagnostics", Feature: "Diagnostics" },
          note: "_Added by Verdikt._",
          text: "```text\nVersions\n```",
        },
      ],
      marker: "<!-- verdikt:from-app -->",
      writingHeadings: {
        Bug: "Steps to reproduce",
        Feature: "What you propose",
      },
      hidden: [{ kind: "device", value: "alexs-mbp" }],
    });
  });

  it("still drafts the words, without the diagnostics, when it cannot tell all there is to hide", async () => {
    vi.spyOn(bed.module.get(ServerService), "connections").mockRejectedValue(
      new Error("no server"),
    );

    const draft = await bed.queries.execute(
      new DraftReportQuery({
        words: "It broke on alexs-mbp",
        diagnostics: "Versions",
      }),
    );

    expect(draft).toMatchObject({
      title: "It broke on [device]",
      sections: [{ kind: "words", text: "It broke on [device]" }],
    });
  });
});
