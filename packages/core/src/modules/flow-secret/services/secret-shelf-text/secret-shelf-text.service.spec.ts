import {
  FOR_EVERY_SPACE,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { SecretShelfTextService } from "@repo/core/modules/flow-secret/services/secret-shelf-text/secret-shelf-text.service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-18T10:00:00.000Z");
const mapper = new SecretShelfTextService(new SecretShelfDomainService());
const SHELF: SecretShelf = {
  secrets: [
    {
      space: null,
      name: "SLACK_BOT_TOKEN",
      value: 'xoxb-1234 "quoted"\nline',
      flows: ["ship-compare"],
      tools: ["videos/search"],
      setAt: AT,
      replacedAt: null,
      usedAt: AT,
    },
    {
      space: "org-acme",
      name: "SLACK_BOT_TOKEN",
      value: "xoxb-acme-value",
      flows: null,
      tools: [],
      setAt: AT,
      replacedAt: null,
      usedAt: null,
    },
  ],
  retired: ["xoxb-old-value"],
  startedAgainAt: new Date("2026-09-30T08:00:00.000Z"),
  bySpace: true,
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
    expect(text).toContain('[org-acme]\nSLACK_BOT_TOKEN="xoxb-acme-value"');
    expect(mapper.fromFile(text, AT)).toEqual(SHELF);
  });

  it("reads a secret written by hand in the file, for every flow of its space", () => {
    expect(
      mapper.fromFile(
        "LINEAR_TOKEN=lin_12345678\n[org-acme]\nLINEAR_TOKEN=lin_acme_1234\n",
        AT,
      ),
    ).toEqual({
      bySpace: true,
      secrets: [
        {
          space: null,
          name: "LINEAR_TOKEN",
          value: "lin_12345678",
          flows: null,
          tools: [],
          setAt: AT,
          replacedAt: null,
          usedAt: null,
        },
        {
          space: "org-acme",
          name: "LINEAR_TOKEN",
          value: "lin_acme_1234",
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

  it("keeps the common secrets under [*], after Personal and before the organisations, with no new version", () => {
    const shelf: SecretShelf = {
      ...SHELF,
      secrets: [
        SHELF.secrets[0],
        {
          space: FOR_EVERY_SPACE,
          name: "NPM_TOKEN",
          value: "npm_common_value",
          flows: null,
          tools: [],
          setAt: AT,
          replacedAt: null,
          usedAt: null,
        },
        SHELF.secrets[1],
      ].flatMap((secret) => (secret === undefined ? [] : [secret])),
    };

    const text = mapper.toFile(shelf);

    expect(text).toContain(
      '\nSLACK_BOT_TOKEN="xoxb-1234 \\"quoted\\"\\nline"\n[*]\nNPM_TOKEN="npm_common_value"\n[org-acme]\n',
    );
    expect(mapper.fromFile(text, AT)).toEqual(shelf);
    expect(mapper.fromKeychain(mapper.toKeychain(shelf))).toEqual(shelf);
    expect(mapper.toKeychain(shelf).slice(0, 8)).toBe(
      mapper.toKeychain(SHELF).slice(0, 8),
    );
    expect(
      mapper.fromFile("[*]\nNPM_TOKEN=npm_by_hand_1\n", AT)?.secrets,
    ).toMatchObject([{ space: FOR_EVERY_SPACE, name: "NPM_TOKEN" }]);
  });

  it("reads nothing from a keychain entry it does not know, without saying what it held", () => {
    expect(mapper.fromKeychain("xoxb-not-json")).toBeNull();
  });

  it("reads a shelf kept before a secret could be limited to tools or had a space, as one waiting for every space", () => {
    const secret = {
      name: "SLACK_BOT_TOKEN",
      flows: ["ship-compare"],
      setAt: AT.toISOString(),
      replacedAt: null,
      usedAt: AT.toISOString(),
    };
    const upgraded = {
      secrets: [
        {
          ...secret,
          space: null,
          value: "xoxb-12345678",
          tools: [],
          setAt: AT,
          usedAt: AT,
        },
      ],
      retired: [],
      startedAgainAt: null,
      bySpace: false,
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
