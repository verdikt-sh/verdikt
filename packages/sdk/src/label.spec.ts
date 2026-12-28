import { describe, expect, it } from "vitest";

import {
  filledLabels,
  LABEL_KEY_MAX,
  LABEL_VALUE_MAX,
  labelIdentity,
  labelText,
  readLabel,
  readLabelParts,
  sameLabel,
} from "./label.js";

describe("readLabel", () => {
  it("writes the key in lower case and keeps the value as typed", () => {
    expect(readLabel(" Client = Acme  Corp ")).toStrictEqual({
      kind: "label",
      label: { key: "client", value: "Acme Corp" },
    });
  });

  it("reads a key alone as a label without a value", () => {
    expect(readLabel("internal")).toStrictEqual({
      kind: "label",
      label: { key: "internal", value: null },
    });
  });

  it("joins the words of a key with a dash", () => {
    expect(readLabel("cost  center=42")).toStrictEqual({
      kind: "label",
      label: { key: "cost-center", value: "42" },
    });
  });

  it("writes an accent the same way however it was typed", () => {
    expect(readLabel("e\u0301quipe=Cre\u0301dit")).toStrictEqual({
      kind: "label",
      label: { key: "\u00e9quipe", value: "Cr\u00e9dit" },
    });
  });

  it.each(["client: Acme", "client:Acme", "client = Acme"])(
    "takes the first : or = of %s as the separator",
    (text) => {
      expect(readLabel(text)).toStrictEqual({
        kind: "label",
        label: { key: "client", value: "Acme" },
      });
    },
  );

  it("keeps the signs that follow the first one in the value", () => {
    expect(readLabel("slot=9:30")).toStrictEqual({
      kind: "label",
      label: { key: "slot", value: "9:30" },
    });
  });

  it.each([
    ["", "no-key"],
    ["=acme", "no-key"],
    ["client=", "no-value"],
    ["1client=acme", "key-start"],
    ["cli/ent=acme", "key-characters"],
    ["verdikt.x=1", "key-reserved"],
    ["Verdikt.x=1", "key-reserved"],
    ["client=acme\nnova", "value-lines"],
    ["client=ac\u200bme", "value-characters"],
  ])("refuses %j", (text, reason) => {
    expect(readLabel(text)).toStrictEqual({ kind: "refused", reason });
  });
});

describe("readLabelParts", () => {
  it("takes a key and a value of the longest size, and refuses one more character", () => {
    const longest = {
      key: "k".repeat(LABEL_KEY_MAX),
      value: "v".repeat(LABEL_VALUE_MAX),
    };

    expect(readLabelParts(longest)).toStrictEqual({
      kind: "label",
      label: longest,
    });
    expect(
      readLabelParts({ ...longest, key: `${longest.key}k` }),
    ).toStrictEqual({ kind: "refused", reason: "key-too-long" });
    expect(
      readLabelParts({ ...longest, value: `${longest.value}v` }),
    ).toStrictEqual({ kind: "refused", reason: "value-too-long" });
  });
});

describe("labelText and labelIdentity", () => {
  it("writes a label as key=value, and a label without a value as its key", () => {
    expect(labelText({ key: "client", value: "Acme" })).toBe("client=Acme");
    expect(labelText({ key: "internal", value: null })).toBe("internal");
  });

  it("gives two spellings of one value the same identity", () => {
    expect(labelIdentity({ key: "client", value: "ACME" })).toBe(
      labelIdentity({ key: "client", value: "Acme" }),
    );
  });

  it("calls two labels the same whatever the case of their value, and never across keys", () => {
    const acme = { key: "client", value: "Acme" };
    expect(sameLabel(acme, { key: "client", value: "ACME" })).toBe(true);
    expect(sameLabel(acme, { key: "project", value: "Acme" })).toBe(false);
    expect(sameLabel(acme, { key: "client", value: null })).toBe(false);
  });
});

describe("filledLabels", () => {
  const CLIENT = {
    key: "client",
    value: { kind: "input", name: "client" },
  } as const;

  it("fills a label from its input, leaves an empty one out, and leaves to the run what a step finds", () => {
    const templates = [
      CLIENT,
      { key: "internal", value: { kind: "text", text: null } },
      { key: "owner", value: { kind: "output", step: "find", key: "owner" } },
    ] as const;

    expect(filledLabels(templates, { client: " Acme " })).toStrictEqual({
      labels: [
        { key: "client", value: "Acme" },
        { key: "internal", value: null },
      ],
      refused: [],
    });
    expect(filledLabels(templates, {}).labels).toStrictEqual([
      { key: "internal", value: null },
    ]);
  });

  it("says why a typed value cannot be a label", () => {
    expect(
      filledLabels([CLIENT], { client: "a".repeat(LABEL_VALUE_MAX + 1) }),
    ).toStrictEqual({
      labels: [],
      refused: [{ key: "client", reason: "value-too-long" }],
    });
  });
});
