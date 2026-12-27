import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import type { LabelNameUndo } from "@repo/core/modules/label/domain/label-names/label-names.types";
import type { WrittenLabel } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { labelOf } from "@repo/core/test-utils/label-testing";
import { labelText } from "@repo/sdk/label";
import { beforeEach, describe, expect, it } from "vitest";

function day(number: number): Date {
  return new Date(Date.UTC(2026, 11, number));
}

function written(text: string, setAt = day(1)): WrittenLabel {
  return {
    ...labelOf(text),
    origin: "hand",
    originName: null,
    runId: null,
    setBy: "ada",
    setAt,
  };
}

describe("LabelNamesAggregate", () => {
  let names: LabelNamesAggregate;

  beforeEach(() => {
    names = LabelNamesAggregate.empty("north");
  });

  function rename(
    [from, to]: readonly [string, string],
    at: Date,
  ): LabelNameUndo[] {
    return names.rename({
      from: labelOf(from),
      to: labelOf(to),
      by: "ada",
      at,
    }).undo;
  }

  function hide(
    text: string,
    { at, written: labels = [] }: { at: Date; written?: WrittenLabel[] },
  ): LabelNameUndo[] {
    return names.hide({ label: labelOf(text), written: labels, by: "ada", at });
  }

  function undo(changes: readonly LabelNameUndo[], at = day(20)): void {
    names.undo(changes, { by: "ada", at });
  }

  function shown(...labels: readonly WrittenLabel[]): string[] {
    return names.shown(labels).map(labelText);
  }

  it("shows a renamed value under its new name, whatever its case, and leaves the others", () => {
    rename(["client=acme", "client=Acme Corp"], day(2));

    expect(shown(written("client=ACME"), written("project=acme"))).toEqual([
      "client=Acme Corp",
      "project=acme",
    ]);
    expect(shown(written("client=nova"))).toEqual(["client=nova"]);
  });

  it("follows a chain of renames, and a rename of the case alone", () => {
    rename(["client=acme", "client=corp"], day(2));
    rename(["client=corp", "client=Corp"], day(3));
    rename(["client=Corp", "client=group"], day(4));

    expect(shown(written("client=acme"))).toEqual(["client=group"]);
    expect(shown(written("client=corp"))).toEqual(["client=group"]);
  });

  it("names a label set later under the old name as the others", () => {
    rename(["client=acme", "client=corp"], day(2));

    expect(names.shownFor(labelOf("client=acme"))).toEqual(
      labelOf("client=corp"),
    );
  });

  it("merges into the name a value has now, not the one typed", () => {
    rename(["client=nova", "client=orbit"], day(2));

    const { target } = names.rename({
      from: labelOf("client=acme"),
      to: labelOf("client=nova"),
      by: "ada",
      at: day(3),
    });

    expect(target).toEqual(labelOf("client=orbit"));
    expect(shown(written("client=acme"))).toEqual(["client=orbit"]);
  });

  it("takes an old name back, for every label that had one of the two", () => {
    rename(["client=acme", "client=corp"], day(2));
    rename(["client=corp", "client=group"], day(3));
    rename(["client=group", "client=acme"], day(4));

    for (const text of ["client=acme", "client=corp", "client=group"]) {
      expect(shown(written(text))).toEqual(["client=acme"]);
    }
  });

  it("keeps hidden what was hidden under a name that is taken back", () => {
    hide("client=acme", { at: day(2) });
    rename(["client=acme", "client=corp"], day(4));
    rename(["client=corp", "client=acme"], day(5));

    expect(shown(written("client=acme", day(1)))).toEqual([]);
    expect(shown(written("client=acme", day(3)))).toEqual(["client=acme"]);
    expect(shown(written("client=corp", day(1)))).toEqual(["client=acme"]);
  });

  it("shows one label when two of a task have the same name now, the last one set", () => {
    rename(["urgent", "important"], day(3));

    expect(
      names.shown([
        written("important", day(1)),
        { ...written("urgent", day(2)), setBy: "grace" },
      ]),
    ).toEqual([
      expect.objectContaining({
        key: "important",
        setBy: "grace",
      }),
    ]);
  });

  it("changes nothing when the name stays the same", () => {
    expect(rename(["client=acme", "client=acme"], day(2))).toEqual([]);
    expect(names.changedNames).toEqual([]);
  });

  it("hides a label from where it is now, its old names too, and shows it once set again", () => {
    rename(["client=acme", "client=corp"], day(2));
    hide("client=corp", { at: day(3) });

    expect(shown(written("client=acme"))).toEqual([]);
    expect(shown(written("client=corp", day(2)))).toEqual([]);
    expect(shown(written("client=corp", day(3)))).toEqual(["client=corp"]);
  });

  it("hides a label another device set with a clock ahead of this one", () => {
    const ahead = written("client=acme", day(9));

    hide("client=acme", { at: day(2), written: [ahead] });

    expect(shown(ahead)).toEqual([]);
    const again = names.visibleFrom(ahead, day(3));
    expect(shown(written("client=acme", again))).toEqual(["client=acme"]);
  });

  it("shows again under a hidden name what is renamed to it", () => {
    hide("client=acme", { at: day(2) });
    rename(["client=nova", "client=acme"], day(3));

    expect(shown(written("client=nova"))).toEqual(["client=acme"]);
    expect(shown(written("client=acme"))).toEqual([]);
  });

  it("shows again what is renamed to a name hidden by a clock ahead of this one", () => {
    hide("client=acme", {
      at: day(2),
      written: [written("client=acme", day(9))],
    });
    rename(["client=nova", "client=acme"], day(3));

    expect(shown(written("client=nova"))).toEqual(["client=acme"]);
    expect(shown(written("client=acme", day(9)))).toEqual([]);
  });

  it("shows again a hidden name taken back while it was hidden by a clock ahead", () => {
    hide("client=acme", {
      at: day(2),
      written: [written("client=acme", day(9))],
    });
    rename(["client=acme", "client=corp"], day(3));
    rename(["client=corp", "client=acme"], day(4));

    expect(shown(written("client=corp"))).toEqual(["client=acme"]);
  });

  it("says where each old name leads now, and nothing for a name undone or only hidden", () => {
    rename(["client=acme", "client=corp"], day(2));
    rename(["client=corp", "client=group"], day(3));
    undo(rename(["client=nova", "client=orbit"], day(4)));
    hide("internal", { at: day(5) });

    expect(names.renamed).toEqual([
      { label: labelOf("client=acme"), now: labelOf("client=group") },
      { label: labelOf("client=corp"), now: labelOf("client=group") },
    ]);
  });

  it("puts everything back on Undo, merged or hidden", () => {
    const merged = rename(["client=acme", "client=nova"], day(2));
    undo(merged);

    expect(shown(written("client=acme"))).toEqual(["client=acme"]);
    const hidden = hide("client=acme", { at: day(3) });
    undo(hidden);
    expect(shown(written("client=acme"))).toEqual(["client=acme"]);
  });

  it("puts back a hide an undone rename came after, and shows nothing it hid", () => {
    rename(["client=acme", "client=corp"], day(2));
    hide("client=corp", { at: day(3) });
    const back = rename(["client=corp", "client=acme"], day(4));

    undo(back, day(5));

    expect(shown(written("client=acme"))).toEqual([]);
  });

  it("undoes one rename and keeps another one made since", () => {
    const first = rename(["client=acme", "client=corp"], day(2));
    rename(["client=nova", "client=orbit"], day(3));

    undo(first);

    expect(shown(written("client=acme"))).toEqual(["client=acme"]);
    expect(shown(written("client=nova"))).toEqual(["client=orbit"]);
  });

  it("refuses to undo a name that was changed again since", () => {
    const first = rename(["client=acme", "client=corp"], day(2));
    const second = rename(["client=corp", "client=acme"], day(2));

    expect(() => {
      undo(first);
    }).toThrowError(expect.objectContaining({ code: "LABEL.NAMED_SINCE" }));
    expect(shown(written("client=corp"))).toEqual(["client=acme"]);

    undo(second);
    undo(first);
    expect(shown(written("client=acme"))).toEqual(["client=acme"]);
    expect(shown(written("client=corp"))).toEqual(["client=corp"]);
  });
});
