import { describe, expect, it } from "vitest";

import { LabelNameSaveReader } from "~/sync/domain/mutation/label-name-save.mutation";

const NAME_ID = "01970000-0000-7000-8000-000000000009";

function nameArgs(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: NAME_ID,
    visibility: "organization",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    key: "client",
    value: "acme",
    toKey: null,
    toValue: "Acme Corp",
    hiddenBefore: null,
    ...overrides,
  };
}

describe("a labelName.save mutation", () => {
  const reader = new LabelNameSaveReader();

  it("reads the new name of a value and targets its row, under no parent", () => {
    expect(reader.read(nameArgs())).toEqual({
      name: "labelName.save",
      args: nameArgs(),
      target: { table: "label_name", id: NAME_ID },
      parent: null,
    });
  });

  it("reads the new name of a key, a label hidden, and one undone", () => {
    const key = { value: null, toKey: "customer", toValue: null };
    const hidden = { toValue: null, hiddenBefore: "2026-11-01T10:00:00.000Z" };
    const undone = { toValue: null, deletedAt: "2026-11-02T10:00:00.000Z" };

    for (const read of [key, hidden, undone]) {
      expect(reader.read(nameArgs(read))?.args).toEqual(nameArgs(read));
    }
  });

  it("refuses a key renamed as a value, and a value renamed as a key", () => {
    expect(reader.read(nameArgs({ value: null }))).toBeNull();
    expect(
      reader.read(nameArgs({ toKey: "customer", toValue: null })),
    ).toBeNull();
  });

  it("refuses a name no label may have", () => {
    expect(reader.read(nameArgs({ key: "Client" }))).toBeNull();
    expect(reader.read(nameArgs({ toValue: "two\nlines" }))).toBeNull();
  });
});
