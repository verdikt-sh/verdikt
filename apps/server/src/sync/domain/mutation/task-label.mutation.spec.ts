import {
  SYNC_LABEL_KEY_MAX,
  SYNC_LABEL_ORIGIN_MAX,
  SYNC_LABEL_VALUE_MAX,
} from "@repo/server-contract/sync.contract";
import { describe, expect, it } from "vitest";

import { TaskLabelReader } from "~/sync/domain/mutation/task-label.mutation";

const TASK_ID = "01970000-0000-7000-8000-000000000001";

const SET_AT = "2026-11-01T10:00:00.000Z";

function label(overrides: Record<string, unknown> = {}) {
  return {
    key: "client",
    value: "Acme Corp",
    originKind: "hand",
    originName: null,
    setAt: SET_AT,
    ...overrides,
  };
}

function change(set: Record<string, unknown>[], remove: string[] = []) {
  return { id: TASK_ID, updatedAt: SET_AT, set, remove };
}

describe("a task.label mutation", () => {
  const reader = new TaskLabelReader();

  it("reads the labels set and removed, on a task its owner or a member who manages labels may label", () => {
    const args = change(
      [label(), label({ key: "urgent", value: null })],
      ["project"],
    );

    expect(reader.read(args)).toEqual({
      name: "task.label",
      args,
      target: { table: "task", id: TASK_ID },
      parent: { table: "task", id: TASK_ID, attach: "owner-or-label-manager" },
    });
  });

  it("refuses a change of nothing, and one that names a key twice", () => {
    expect(reader.read(change([]))).toBeNull();
    expect(reader.read(change([label(), label({ value: "Nova" })]))).toBeNull();
    expect(reader.read(change([label()], ["client"]))).toBeNull();
  });

  it.each(["client", "équipe", "cost-center", "sprint_4.2", "verdikt.run"])(
    "takes the key %s",
    (key) => {
      expect(reader.read(change([label({ key })]))).not.toBeNull();
    },
  );

  it.each([
    ["empty", ""],
    ["in upper case", "Client"],
    ["with a space", "cost center"],
    ["that starts with a digit", "1client"],
    ["with a separator", "client=acme"],
    ["not composed", "e\u0301quipe"],
    ["too long", "k".repeat(SYNC_LABEL_KEY_MAX + 1)],
  ])("refuses a key %s, set or removed", (_, key) => {
    expect(reader.read(change([label({ key })]))).toBeNull();
    expect(reader.read(change([], [key]))).toBeNull();
  });

  it.each([
    ["empty", ""],
    ["with blanks around it", " Acme"],
    ["on two lines", "Acme\nCorp"],
    ["on two lines by a line separator", "Acme\u2028Corp"],
    ["with a NUL, which the database cannot hold", "Acme\u0000"],
    ["with an invisible character", "Ac\u200Bme"],
    ["not composed", "Cafe\u0301"],
    ["too long", "v".repeat(SYNC_LABEL_VALUE_MAX + 1)],
  ])("refuses a value %s", (_, value) => {
    expect(reader.read(change([label({ value })]))).toBeNull();
  });

  it("keeps an origin it does not know as it came, for the apps that know it", () => {
    const read = reader.read(change([label({ originKind: "schedule" })]));

    expect(read?.args.set[0]?.originKind).toBe("schedule");
    expect(
      reader.read(
        change([label({ originKind: "o".repeat(SYNC_LABEL_ORIGIN_MAX + 1) })]),
      ),
    ).toBeNull();
  });
});
