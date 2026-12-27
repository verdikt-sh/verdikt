import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { labelText } from "@repo/sdk/label";
import { beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const MONDAY = new Date("2026-12-07T09:00:00.000Z");
const TUESDAY = new Date("2026-12-08T09:00:00.000Z");
const ACME = { key: "client", value: "Acme" };
const NOVA = { key: "client", value: "Nova" };
const INTERNAL = { key: "internal", value: null };

describe("LabelSetAggregate", () => {
  let labels: LabelSetAggregate;

  beforeEach(() => {
    labels = LabelSetAggregate.empty({
      taskId: TASK,
      orgId: "personal",
      at: MONDAY,
    });
    labels.changeByHand({
      set: [ACME, INTERNAL],
      remove: [],
      by: "ada",
      at: MONDAY,
    });
  });

  function change(input: {
    set?: readonly { key: string; value: string | null }[];
    remove?: readonly string[];
  }): boolean {
    return labels.changeByHand({
      set: [],
      remove: [],
      ...input,
      by: "grace",
      at: TUESDAY,
    });
  }

  it("holds one value for each key, the last one written, with who wrote it and when", () => {
    expect(change({ set: [{ key: " Client", value: " Nova " }] })).toBe(true);

    expect(labels.labels).toEqual([
      {
        ...NOVA,
        origin: "hand",
        originName: null,
        runId: null,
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
    const there = { orgId: "northwind", owner: "ada-at-northwind" };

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
});
