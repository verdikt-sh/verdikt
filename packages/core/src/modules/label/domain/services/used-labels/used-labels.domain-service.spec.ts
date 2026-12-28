import { UsedLabelsDomainService } from "@repo/core/modules/label/domain/services/used-labels/used-labels.domain-service";
import { labelText } from "@repo/sdk/label";
import { describe, expect, it } from "vitest";

function ranked(
  ...spellings: readonly (readonly [string | null, number])[]
): string[] {
  return new UsedLabelsDomainService()
    .ranked(
      spellings.flatMap(([value, tasks]) =>
        Array.from({ length: tasks }, () => ({ key: "client", value })),
      ),
    )
    .map(({ label, tasks }) => `${labelText(label)} ${String(tasks)}`);
}

describe("UsedLabelsDomainService", () => {
  it("lists the label most tasks carry first, then by name", () => {
    expect(ranked(["Orbit", 1], ["Nova", 1], ["Acme", 3])).toEqual([
      "client=Acme 3",
      "client=Nova 1",
      "client=Orbit 1",
    ]);
  });

  it("counts the spellings of one value together, under the one written most", () => {
    expect(ranked(["acme", 1], ["Nova", 3], ["Acme", 4])).toEqual([
      "client=Acme 5",
      "client=Nova 3",
    ]);
  });

  it("adds up a spelling counted in several parts before it picks the one written most", () => {
    expect(ranked(["Acme", 3], ["ACME", 4], ["Acme", 3])).toEqual([
      "client=Acme 10",
    ]);
  });

  it("keeps a key without a value apart from the same key with one", () => {
    expect(ranked([null, 1], ["Acme", 2])).toEqual([
      "client=Acme 2",
      "client 1",
    ]);
  });
});
