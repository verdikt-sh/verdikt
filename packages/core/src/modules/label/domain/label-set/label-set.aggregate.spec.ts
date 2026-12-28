import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { labelOf } from "@repo/core/test-utils/label-testing";
import { labelText } from "@repo/sdk/label";
import { beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const MONDAY = new Date("2026-12-07T09:00:00.000Z");
const TUESDAY = new Date("2026-12-08T09:00:00.000Z");
const ACME = { key: "client", value: "Acme" };
const NOVA = { key: "client", value: "Nova" };
const INTERNAL = { key: "internal", value: null };

function labelledWith(
  ...written: readonly (readonly [string, Date])[]
): LabelSetAggregate {
  const labelled = LabelSetAggregate.empty({
    taskId: TASK,
    orgId: "personal",
    at: MONDAY,
  });
  for (const [text, at] of written) {
    labelled.change({
      author: { origin: "hand", name: null },
      set: [labelOf(text)],
      remove: [],
      by: "ada",
      at,
      names: LabelNamesAggregate.empty("personal"),
    });
  }
  return labelled;
}

describe("LabelSetAggregate", () => {
  let labels: LabelSetAggregate;
  let names: LabelNamesAggregate;

  beforeEach(() => {
    names = LabelNamesAggregate.empty("personal");
    labels = LabelSetAggregate.empty({
      taskId: TASK,
      orgId: "personal",
      at: MONDAY,
    });
    labels.change({
      author: { origin: "hand", name: null },
      set: [ACME, INTERNAL],
      remove: [],
      by: "ada",
      at: MONDAY,
      names: LabelNamesAggregate.empty("personal"),
    });
  });

  function change(input: {
    set?: readonly { key: string; value: string | null }[];
    remove?: readonly string[];
  }): boolean {
    return labels.change({
      author: { origin: "hand", name: null },
      set: [],
      remove: [],
      ...input,
      by: "grace",
      at: TUESDAY,
      names,
    });
  }

  function rename(from: string, to: string): void {
    names.rename({
      from: labelOf(from),
      to: labelOf(to),
      by: "ada",
      at: MONDAY,
    });
  }

  function shown(): string[] {
    return names.shown(labels.labels).map(labelText);
  }

  it("holds one value for each key, the last one written, with who wrote it and when", () => {
    expect(change({ set: [{ key: " Client", value: " Nova " }] })).toBe(true);

    expect(labels.labels).toEqual([
      {
        ...NOVA,
        origin: "hand",
        originName: null,
        setBy: "grace",
        setAt: TUESDAY,
      },
      expect.objectContaining({ ...INTERNAL, setBy: "ada", setAt: MONDAY }),
    ]);
  });

  it("keeps the last of two values given for one key", () => {
    change({ set: [NOVA, { key: "CLIENT", value: "Orbit" }] });

    expect(labels.labels.map(labelText)).toEqual(["client=Orbit", "internal"]);
  });

  it("removes a key, and says which one left", () => {
    expect(change({ remove: ["client", "unknown"] })).toBe(true);

    expect(labels.labels.map(labelText)).toEqual(["internal"]);
    expect(labels.removedKeys).toEqual(["client"]);
  });

  it("writes a key that the same change removes and sets", () => {
    change({ set: [NOVA], remove: ["client"] });

    expect(labels.labels.map(labelText)).toEqual(["client=Nova", "internal"]);
    expect(labels.removedKeys).toEqual([]);
  });

  it("no longer counts as removed a key set again", () => {
    change({ remove: ["client"] });
    change({ set: [NOVA] });

    expect(labels.removedKeys).toEqual([]);
  });

  it("changes nothing when the labels are already there, or already gone", () => {
    expect(change({ set: [ACME], remove: ["project"] })).toBe(false);

    expect(labels.labels[0]).toMatchObject({ setBy: "ada", setAt: MONDAY });
  });

  it("takes every label of a change or none", () => {
    expect(() =>
      change({ set: [NOVA, { key: "1st", value: null }] }),
    ).toThrowError(
      expect.objectContaining({
        code: "LABEL.REFUSED",
        metadata: { reason: "key-start" },
      }),
    );

    expect(labels.labels.map(labelText)).toEqual(["client=Acme", "internal"]);
  });

  it("follows its task into another organisation, under who the owner is there", () => {
    const there = {
      orgId: "northwind",
      owner: "ada-at-northwind",
      left: names,
      reached: LabelNamesAggregate.empty("northwind"),
    };

    expect(labels.follow(there)).toBe(true);
    expect(labels.follow(there)).toBe(false);

    expect(labels.orgId).toBe("northwind");
    expect(labels.labels.map(({ setBy, setAt }) => ({ setBy, setAt }))).toEqual(
      [
        { setBy: "ada-at-northwind", setAt: MONDAY },
        { setBy: "ada-at-northwind", setAt: MONDAY },
      ],
    );
  });

  describe("under the label names of its organisation", () => {
    it("leaves a renamed label as it was written while another one changes, so an Undo finds it", () => {
      rename("client=Acme", "client=Corp");

      change({ set: [labelOf("project=site"), labelOf("client=Corp")] });

      expect(labels.labels.map(labelText)).toEqual([
        "client=Acme",
        "internal",
        "project=site",
      ]);
      expect(shown()).toEqual(["client=Corp", "internal", "project=site"]);
    });

    it("writes the name a label has now, whichever one was typed", () => {
      rename("client=Nova", "client=Orbit");

      change({ set: [NOVA] });

      expect(labels.labels.map(labelText)).toEqual([
        "client=Orbit",
        "internal",
      ]);
    });

    it("removes a label by the name it shows", () => {
      rename("internal", "private");

      expect(change({ remove: ["internal"] })).toBe(false);
      expect(change({ remove: ["private"] })).toBe(true);

      expect(labels.removedKeys).toEqual(["internal"]);
      expect(shown()).toEqual(["client=Acme"]);
    });

    it("keeps a renamed label beside a value set under its old name", () => {
      rename("internal", "private");

      change({ set: [labelOf("internal=yes")] });

      expect(shown()).toEqual(["client=Acme", "internal=yes", "private"]);
    });

    it("keeps a label renamed to a hidden one beside a value set under its old name", () => {
      labels = labelledWith(["a", MONDAY], ["b", MONDAY]);
      names.hide({
        label: labelOf("b"),
        written: labels.labels,
        by: "ada",
        at: MONDAY,
      });
      rename("a", "b");
      expect(shown()).toEqual(["b"]);

      change({ set: [labelOf("a=x")] });

      expect(shown()).toEqual(["a=x", "b"]);
    });

    it("keeps the one of two labels a task shows when a value is set under its old name", () => {
      rename("a", "b");
      labels = labelledWith(["b=v", MONDAY], ["a", TUESDAY]);
      expect(shown()).toEqual(["b"]);

      change({ set: [labelOf("a=x")] });

      expect(shown()).toEqual(["a=x", "b"]);
    });

    it("writes one label when two that lose their keys show the same one", () => {
      labels = labelledWith(["a", MONDAY], ["d", MONDAY]);
      rename("a", "b");
      rename("d", "b");

      change({ set: [labelOf("a=x"), labelOf("d=y")] });

      expect(labels.labels.map(labelText)).toEqual(["a=x", "b", "d=y"]);
    });

    it("shows a hidden label once it is set again", () => {
      const ahead = new Date("2026-12-10T09:00:00.000Z");
      names.hide({
        label: ACME,
        written: labels.labels,
        by: "ada",
        at: ahead,
      });
      expect(shown()).toEqual(["internal"]);

      expect(change({ remove: ["client"] })).toBe(false);
      expect(change({ set: [ACME] })).toBe(true);

      expect(shown()).toEqual(["client=Acme", "internal"]);
    });

    it("takes the names it shows into another organisation, seen even where that label was hidden", () => {
      rename("client=Acme", "client=Corp");
      names.hide({ label: INTERNAL, written: [], by: "ada", at: TUESDAY });
      const reached = LabelNamesAggregate.empty("northwind");
      reached.hide({
        label: labelOf("client=Corp"),
        written: [],
        by: "ada",
        at: TUESDAY,
      });

      labels.follow({
        orgId: "northwind",
        owner: "ada-at-northwind",
        left: names,
        reached,
      });

      expect(labels.labels.map(labelText)).toEqual(["client=Corp"]);
      expect(labels.removedKeys).toEqual(["internal"]);
      expect(reached.shown(labels.labels).map(labelText)).toEqual([
        "client=Corp",
      ]);
    });
  });

  it.each([
    { origin: "flow", name: "report" },
    { origin: "step", name: "identify" },
    { origin: "agent", name: "Claude" },
  ] as const)(
    "takes the last value written, by a person or by a $origin, and who wrote it",
    ({ origin, name }) => {
      const write = (value: string) =>
        labels.change({
          author: { origin, name },
          set: [{ key: "client", value }],
          remove: [],
          by: "ada",
          at: TUESDAY,
          names,
        });

      expect(write("Acme")).toBe(false);
      expect(labels.labels[0]).toMatchObject({ origin: "hand" });

      expect(write("Orbit")).toBe(true);
      expect(labels.labels[0]).toMatchObject({
        value: "Orbit",
        origin,
        originName: name,
      });
      expect(labels.changedKeys).toContain("client");
      expect(labels.changedBy).toBe("ada");

      expect(change({ set: [{ key: "client", value: "Orbit" }] })).toBe(false);
      expect(change({ set: [NOVA] })).toBe(true);
      expect(labels.labels[0]).toMatchObject({ ...NOVA, origin: "hand" });
    },
  );
});
