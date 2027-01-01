import { expect, it } from "vitest";

import {
  ageChoices,
  ageLabel,
  type ServerPolicyChoice,
  sizeChoices,
} from "~/features/settings/lib/server-policy-choices";

const FOREVER = { maxAgeDays: null, afterArchiveDays: null };

function labelsOf(
  choices: readonly ServerPolicyChoice<unknown>[],
): [string | null, string[]][] {
  return [...Map.groupBy(choices, ({ heading }) => heading ?? null)].map(
    ([heading, held]) => [heading, held.map(({ label }) => label)],
  );
}

it("offers an age, or a time once the task is archived", () => {
  expect(
    labelsOf(
      ageChoices({
        kind: "conversations",
        knowsArchive: true,
        current: FOREVER,
      }),
    ),
  ).toEqual([
    [null, ["Forever", "30 days", "90 days", "1 year"]],
    [
      "Once the task is archived",
      [
        "30 days after archive",
        "90 days after archive",
        "1 year after archive",
      ],
    ],
  ]);
});

it("offers ages alone on a server that does not know the archive", () => {
  expect(
    labelsOf(
      ageChoices({ kind: "documents", knowsArchive: false, current: FOREVER }),
    ),
  ).toEqual([[null, ["Forever", "30 days", "90 days", "1 year"]]]);
});

it("keeps replaced documents for less, whatever the archive", () => {
  expect(
    labelsOf(
      ageChoices({
        kind: "replaced-documents",
        knowsArchive: true,
        current: FOREVER,
      }),
    ),
  ).toEqual([[null, ["Forever", "30 days", "90 days"]]]);
});

it("keeps offering a rule that is not among the usual ones", () => {
  const current = { maxAgeDays: 45, afterArchiveDays: 1 };

  expect(ageLabel(current)).toBe("45 days, or 1 day after archive");
  expect(
    ageChoices({ kind: "load", knowsArchive: true, current }).find(
      ({ id }) => id === "45/1",
    )?.value,
  ).toEqual(current);
  expect(labelsOf(sizeChoices(50_000_000_000, "kind"))).toEqual([
    [null, ["No limit", "10 GB", "20 GB", "40 GB", "50 GB", "80 GB"]],
  ]);
});
