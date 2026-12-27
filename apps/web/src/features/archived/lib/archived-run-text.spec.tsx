import { expect, it } from "vitest";

import { occurrence } from "~/__tests__/automations";
import { archivedRunText } from "~/features/archived/lib/archived-run-text";

it("says how many documents a run that is done left", () => {
  const done = occurrence({ status: "done" });

  expect(archivedRunText({ occurrence: done, documentCount: 1 })).toBe(
    "Done · 1 document",
  );
  expect(archivedRunText({ occurrence: done, documentCount: 3 })).toBe(
    "Done · 3 documents",
  );
  expect(archivedRunText({ occurrence: done, documentCount: 0 })).toBe("Done");
  expect(archivedRunText({ occurrence: done, documentCount: null })).toBe(
    "Done",
  );
});

it("says where a run failed, and that one was left before its end", () => {
  expect(
    archivedRunText({
      occurrence: occurrence({
        status: "failed",
        failedStep: { number: 2, name: "Send it" },
      }),
      documentCount: 1,
    }),
  ).toBe("Failed at step 2");
  expect(
    archivedRunText({
      occurrence: occurrence({ status: "canceled" }),
      documentCount: 0,
    }),
  ).toBe("Canceled");
  expect(
    archivedRunText({
      occurrence: occurrence({ status: "waiting" }),
      documentCount: 0,
    }),
  ).toBe("Not finished");
});
