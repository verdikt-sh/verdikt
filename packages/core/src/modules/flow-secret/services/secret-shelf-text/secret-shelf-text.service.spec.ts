import type { SecretShelf } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfTextService } from "@repo/core/modules/flow-secret/services/secret-shelf-text/secret-shelf-text.service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-18T10:00:00.000Z");
const mapper = new SecretShelfTextService();
const SHELF: SecretShelf = {
  secrets: [
    {
      name: "SLACK_BOT_TOKEN",
      value: 'xoxb-1234 "quoted"\nline',
      flows: ["ship-compare"],
      setAt: AT,
      replacedAt: null,
      usedAt: AT,
    },
  ],
  retired: ["xoxb-old-value"],
  startedAgainAt: new Date("2026-09-30T08:00:00.000Z"),
};

describe("SecretShelfTextService", () => {
  it("keeps the secrets through the keychain entry", () => {
    expect(mapper.fromKeychain(mapper.toKeychain(SHELF))).toEqual(SHELF);
  });

  it("keeps the secrets through the plain text file, which says it is plain text", () => {
    const text = mapper.toFile(SHELF);

    expect(text).toContain("plain text, readable by you only (0600)");
    expect(text).toContain('SLACK_BOT_TOKEN="xoxb-1234 \\"quoted\\"\\nline"');
    expect(mapper.fromFile(text, AT)).toEqual(SHELF);
  });

  it("reads a secret written by hand in the file, for every flow", () => {
    expect(mapper.fromFile("LINEAR_TOKEN=lin_12345678\n", AT)).toEqual({
      secrets: [
        {
          name: "LINEAR_TOKEN",
          value: "lin_12345678",
          flows: null,
          setAt: AT,
          replacedAt: null,
          usedAt: null,
        },
      ],
      retired: [],
      startedAgainAt: null,
    });
  });

  it("reads nothing from a keychain entry it does not know, without saying what it held", () => {
    expect(mapper.fromKeychain("xoxb-not-json")).toBeNull();
  });

  it("reads a shelf kept before shelves could start again", () => {
    const { value } = JSON.parse(mapper.toKeychain(SHELF));
    const { startedAgainAt: _, ...before } = value;

    expect(
      mapper.fromKeychain(JSON.stringify({ v: 1, value: before })),
    ).toEqual({ ...SHELF, startedAgainAt: null });
  });
});
