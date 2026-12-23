import { EMPTY_SHELF } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-18T10:00:00.000Z");
const LATER = new Date("2026-12-18T11:00:00.000Z");
const shelves = new SecretShelfDomainService();

function shelfWith(value: string, flows: string[] | null = null) {
  const { shelf } = shelves.set(EMPTY_SHELF, {
    name: "SLACK_BOT_TOKEN",
    value,
    flows,
    at: AT,
  });
  if (shelf === null) {
    throw new Error("refused");
  }
  return shelf;
}

describe("SecretShelfDomainService", () => {
  it("keeps a secret with the flows it is limited to", () => {
    expect(shelfWith("xoxb-12345678", ["ship-compare"]).secrets).toEqual([
      {
        name: "SLACK_BOT_TOKEN",
        value: "xoxb-12345678",
        flows: ["ship-compare"],
        setAt: AT,
        replacedAt: null,
        usedAt: null,
      },
    ]);
  });

  it("refuses a name that is not an environment variable, a value shorter than 8 characters, or no flow", () => {
    const refusals = [
      { name: "slack-token", value: "xoxb-12345678", flows: null },
      { name: "SLACK_BOT_TOKEN", value: "1234567", flows: null },
      { name: "SLACK_BOT_TOKEN", value: "xoxb-12345678", flows: [] },
    ].map((change) => shelves.set(EMPTY_SHELF, { ...change, at: AT }).refused);

    expect(refusals).toEqual(["name", "short", "flows"]);
  });

  it("keeps the old value of a replaced or deleted secret, so it stays masked", () => {
    const { shelf: replaced } = shelves.set(shelfWith("xoxb-old-value"), {
      name: "SLACK_BOT_TOKEN",
      value: "xoxb-new-value",
      flows: null,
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
    const shelf = shelfWith("xoxb-12345678", ["ship-compare"]);

    expect(
      shelves.accessOf(shelf, {
        name: "SLACK_BOT_TOKEN",
        flow: "ship-compare",
      }),
    ).toBe("kept");
    expect(
      shelves.accessOf(shelf, { name: "SLACK_BOT_TOKEN", flow: "deploy" }),
    ).toBe("limited");
    expect(
      shelves.accessOf(shelf, { name: "LINEAR_TOKEN", flow: "deploy" }),
    ).toBe("not-kept");
  });

  it("records when the secrets a step got were last used", () => {
    expect(
      shelves.used(shelfWith("xoxb-12345678"), {
        names: ["SLACK_BOT_TOKEN"],
        at: LATER,
      }).secrets[0]?.usedAt,
    ).toEqual(LATER);
  });
});
