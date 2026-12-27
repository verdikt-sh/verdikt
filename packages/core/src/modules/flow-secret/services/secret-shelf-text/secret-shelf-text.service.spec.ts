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
      tools: ["videos/search"],
      setAt: AT,
      replacedAt: null,
      usedAt: AT,
    },
  ],
  retired: ["xoxb-old-value"],
  startedAgainAt: new Date("2026-09-30T08:00:00.000Z"),
};

function firstVersionOf(secret: object): string {
  return JSON.stringify({ v: 1, value: { secrets: [secret], retired: [] } });
}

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
          tools: [],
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

  it("reads a shelf kept before a secret could be limited to tools, or a shelf start again", () => {
    const secret = {
      name: "SLACK_BOT_TOKEN",
      flows: ["ship-compare"],
      setAt: AT.toISOString(),
      replacedAt: null,
      usedAt: AT.toISOString(),
    };
    const upgraded = {
      secrets: [
        { ...secret, value: "xoxb-12345678", tools: [], setAt: AT, usedAt: AT },
      ],
      retired: [],
      startedAgainAt: null,
    };

    expect(
      mapper.fromKeychain(
        firstVersionOf({ ...secret, value: "xoxb-12345678" }),
      ),
    ).toEqual(upgraded);
    expect(
      mapper.fromFile(
        `# verdikt ${firstVersionOf(secret)}\nSLACK_BOT_TOKEN="xoxb-12345678"\n`,
        AT,
      ),
    ).toEqual(upgraded);
  });
});
