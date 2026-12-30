import {
  EMPTY_SHELF,
  FOR_EVERY_SPACE,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-18T10:00:00.000Z");
const LATER = new Date("2026-12-18T11:00:00.000Z");
const ORG = "org-acme";
const shelves = new SecretShelfDomainService();

function shelfWith(
  value: string,
  {
    flows = null,
    tools = [],
  }: { flows?: string[] | null; tools?: string[] } = {},
) {
  const { shelf } = shelves.set(EMPTY_SHELF, {
    space: null,
    name: "SLACK_BOT_TOKEN",
    value,
    flows,
    tools,
    at: AT,
  });
  if (shelf === null) {
    throw new Error("refused");
  }
  return shelf;
}

function withCommon(
  shelf: SecretShelf,
  { flows = null }: { flows?: string[] | null } = {},
): SecretShelf {
  const changed = shelves.set(shelf, {
    space: FOR_EVERY_SPACE,
    name: "SLACK_BOT_TOKEN",
    value: "xoxb-common-value",
    flows,
    tools: [],
    at: AT,
  });
  if (changed.shelf === null) {
    throw new Error("refused");
  }
  return changed.shelf;
}

describe("SecretShelfDomainService", () => {
  it("keeps a secret with the flows it is limited to", () => {
    expect(
      shelfWith("xoxb-12345678", { flows: ["ship-compare"] }).secrets,
    ).toEqual([
      {
        space: null,
        name: "SLACK_BOT_TOKEN",
        value: "xoxb-12345678",
        flows: ["ship-compare"],
        tools: [],
        setAt: AT,
        replacedAt: null,
        usedAt: null,
      },
    ]);
  });

  it("refuses a name that is not an environment variable, a value shorter than 8 characters, or a limit that names nothing or is not one", () => {
    const refusals = [
      { name: "slack-token", value: "xoxb-12345678", flows: null, tools: [] },
      { name: "SLACK_BOT_TOKEN", value: "1234567", flows: null, tools: [] },
      { name: "SLACK_BOT_TOKEN", value: "xoxb-12345678", flows: [], tools: [] },
      {
        name: "SLACK_BOT_TOKEN",
        value: "xoxb-12345678",
        flows: null,
        tools: ["videos/search"],
      },
    ].map(
      (change) =>
        shelves.set(EMPTY_SHELF, { ...change, space: null, at: AT }).refused,
    );

    expect(refusals).toEqual(["name", "short", "flows", "flows"]);
  });

  it("keeps the old value of a replaced or deleted secret, so it stays masked", () => {
    const { shelf: replaced } = shelves.set(shelfWith("xoxb-old-value"), {
      space: null,
      name: "SLACK_BOT_TOKEN",
      value: "xoxb-new-value",
      flows: null,
      tools: [],
      at: LATER,
    });

    expect(replaced?.retired).toEqual(["xoxb-old-value"]);
    expect(replaced?.secrets[0]).toMatchObject({
      setAt: AT,
      replacedAt: LATER,
    });
    expect(
      replaced === null
        ? null
        : shelves.forget(replaced, { space: null, name: "SLACK_BOT_TOKEN" }),
    ).toMatchObject({
      secrets: [],
      retired: ["xoxb-new-value", "xoxb-old-value"],
    });
  });

  it("gives a secret to the flows it is limited to only", () => {
    const shelf = shelfWith("xoxb-12345678", { flows: ["ship-compare"] });

    expect(
      shelves.accessOf(shelf, {
        space: null,
        name: "SLACK_BOT_TOKEN",
        reader: { kind: "flow", name: "ship-compare" },
      }),
    ).toBe("kept");
    expect(
      shelves.accessOf(shelf, {
        space: null,
        name: "SLACK_BOT_TOKEN",
        reader: { kind: "flow", name: "deploy" },
      }),
    ).toBe("limited");
    expect(
      shelves.accessOf(shelf, {
        space: null,
        name: "LINEAR_TOKEN",
        reader: { kind: "flow", name: "deploy" },
      }),
    ).toBe("not-kept");
  });

  it.each([
    { limit: "none", flows: null, tools: [], access: "kept" },
    { limit: "a flow", flows: ["ship"], tools: [], access: "limited" },
    {
      limit: "a flow of the same name",
      flows: ["videos/search"],
      tools: [],
      access: "limited",
    },
    {
      limit: "another tool",
      flows: [],
      tools: ["videos/list"],
      access: "limited",
    },
    {
      limit: "a flow and the tool",
      flows: ["ship"],
      tools: ["videos/search"],
      access: "kept",
    },
  ])(
    "answers a tool about a secret limited to: $limit",
    ({ flows, tools, access }) => {
      expect(
        shelves.accessOf(shelfWith("xoxb-12345678", { flows, tools }), {
          space: null,
          name: "SLACK_BOT_TOKEN",
          reader: { kind: "tool", name: "videos/search" },
        }),
      ).toBe(access);
    },
  );

  it("records when the secrets a step got were last used", () => {
    expect(
      shelves.used(shelfWith("xoxb-12345678"), {
        space: null,
        names: ["SLACK_BOT_TOKEN"],
        at: LATER,
      }).secrets[0]?.usedAt,
    ).toEqual(LATER);
  });

  it("keeps a secret of the same name apart in each space", () => {
    const { shelf } = shelves.set(shelfWith("xoxb-personal-1"), {
      space: ORG,
      name: "SLACK_BOT_TOKEN",
      value: "xoxb-acme-value",
      flows: null,
      tools: [],
      at: AT,
    });
    if (shelf === null) {
      throw new Error("refused");
    }

    expect(
      [null, ORG, "org-other"].map(
        (space) =>
          shelves.find(shelf, { space, name: "SLACK_BOT_TOKEN" })?.value ??
          null,
      ),
    ).toEqual(["xoxb-personal-1", "xoxb-acme-value", null]);
    expect(
      shelves.forget(shelf, { space: ORG, name: "SLACK_BOT_TOKEN" }).secrets,
    ).toMatchObject([{ space: null, value: "xoxb-personal-1" }]);
  });

  describe("for every space", () => {
    it("gives a space the common secret it keeps none of, and its own over the common one", () => {
      const { shelf } = shelves.set(withCommon(EMPTY_SHELF), {
        space: ORG,
        name: "SLACK_BOT_TOKEN",
        value: "xoxb-acme-value",
        flows: null,
        tools: [],
        at: AT,
      });
      if (shelf === null) {
        throw new Error("refused");
      }

      expect(
        [null, ORG, "org-other"].map(
          (space) =>
            shelves.readable(shelf, { space, name: "SLACK_BOT_TOKEN" })
              ?.value ?? null,
        ),
      ).toEqual(["xoxb-common-value", "xoxb-acme-value", "xoxb-common-value"]);
      expect(
        shelves.find(shelf, { space: null, name: "SLACK_BOT_TOKEN" }),
      ).toBeNull();
    });

    it("lets a space's own secret limited to other flows hide the common one", () => {
      const shelf = withCommon(
        shelfWith("xoxb-personal-1", { flows: ["deploy"] }),
      );
      const access = (space: string | null) =>
        shelves.accessOf(shelf, {
          space,
          name: "SLACK_BOT_TOKEN",
          reader: { kind: "flow", name: "ship" },
        });

      expect(access(null)).toBe("limited");
      expect(access(ORG)).toBe("kept");
    });

    it("records the use of the common secret a step got, and leaves a space's own as it was", () => {
      const shelf = withCommon(shelfWith("xoxb-personal-1"));

      const used = shelves.used(shelf, {
        space: ORG,
        names: ["SLACK_BOT_TOKEN"],
        at: LATER,
      });

      expect(
        used.secrets.map(({ space, usedAt }) => ({ space, usedAt })),
      ).toEqual([
        { space: null, usedAt: null },
        { space: FOR_EVERY_SPACE, usedAt: LATER },
      ]);
    });
  });

  it("copies each secret of a shelf kept before spaces into every space", () => {
    const before = { ...shelfWith("xoxb-12345678"), bySpace: false };

    const spread = shelves.spread(before, [null, ORG]);

    expect(spread.bySpace).toBe(true);
    expect(
      spread.secrets.map(({ space, name, value }) => ({ space, name, value })),
    ).toEqual([
      { space: null, name: "SLACK_BOT_TOKEN", value: "xoxb-12345678" },
      { space: ORG, name: "SLACK_BOT_TOKEN", value: "xoxb-12345678" },
    ]);
    expect(shelves.spread(spread, [null, ORG, "org-other"])).toBe(spread);
  });
});
