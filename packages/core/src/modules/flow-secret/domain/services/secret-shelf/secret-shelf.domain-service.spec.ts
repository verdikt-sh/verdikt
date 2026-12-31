import { EMPTY_SHELF } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-18T10:00:00.000Z");
const LATER = new Date("2026-12-18T11:00:00.000Z");
const shelves = new SecretShelfDomainService();

function shelfWith(
  value: string,
  {
    flows = null,
    tools = [],
  }: { flows?: string[] | null; tools?: string[] } = {},
) {
  const { shelf } = shelves.set(EMPTY_SHELF, {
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

describe("SecretShelfDomainService", () => {
  it("keeps a secret with the flows it is limited to", () => {
    expect(
      shelfWith("xoxb-12345678", { flows: ["ship-compare"] }).secrets,
    ).toEqual([
      {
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
    ].map((change) => shelves.set(EMPTY_SHELF, { ...change, at: AT }).refused);

    expect(refusals).toEqual(["name", "short", "flows", "flows"]);
  });

  it("keeps the old value of a replaced or deleted secret, so it stays masked", () => {
    const { shelf: replaced } = shelves.set(shelfWith("xoxb-old-value"), {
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
      replaced === null ? null : shelves.forget(replaced, "SLACK_BOT_TOKEN"),
    ).toMatchObject({
      secrets: [],
      retired: ["xoxb-new-value", "xoxb-old-value"],
    });
  });

  it("gives a secret to the flows it is limited to only", () => {
    const shelf = shelfWith("xoxb-12345678", { flows: ["ship-compare"] });

    expect(
      shelves.accessOf(shelf, {
        name: "SLACK_BOT_TOKEN",
        reader: { kind: "flow", name: "ship-compare" },
      }),
    ).toBe("kept");
    expect(
      shelves.accessOf(shelf, {
        name: "SLACK_BOT_TOKEN",
        reader: { kind: "flow", name: "deploy" },
      }),
    ).toBe("limited");
    expect(
      shelves.accessOf(shelf, {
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
          name: "SLACK_BOT_TOKEN",
          reader: { kind: "tool", name: "videos/search" },
        }),
      ).toBe(access);
    },
  );

  it("records when the secrets a step got were last used", () => {
    expect(
      shelves.used(shelfWith("xoxb-12345678"), {
        names: ["SLACK_BOT_TOKEN"],
        at: LATER,
      })?.secrets[0]?.usedAt,
    ).toEqual(LATER);
  });

  it("records a use once an hour at most, and again when the clock went back", () => {
    const names = ["SLACK_BOT_TOKEN"];
    const after = (minutes: number) =>
      new Date(LATER.getTime() + minutes * 60_000);
    const used = shelves.used(shelfWith("xoxb-12345678"), { names, at: LATER });
    if (used === null) {
      throw new Error("the first use was not recorded");
    }

    expect(shelves.used(used, { names, at: after(59) })).toBeNull();
    expect(shelves.used(used, { names: ["OTHER"], at: after(90) })).toBeNull();
    expect(
      shelves.used(used, { names, at: after(60) })?.secrets[0]?.usedAt,
    ).toEqual(after(60));
    expect(
      shelves.used(used, { names, at: after(-1) })?.secrets[0]?.usedAt,
    ).toEqual(after(-1));
  });
});
