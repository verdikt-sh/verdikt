import { createRouterClient, safe } from "@orpc/server";
import { AT_THE_WINDOW } from "@repo/host/command/actor";
import { deviceStorageRouter } from "@repo/host/rpc/device-storage.router";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = "0190a3c2-7b1e-7c00-8000-00000000a001";
const RULE = {
  id: null,
  pattern: "node_modules",
  scope: "all",
  action: { type: "remove", unusedDays: 7 },
} as const;

describe("the storage of this device over the host router", () => {
  let bed: CommandBed;

  function client() {
    return createRouterClient(deviceStorageRouter, {
      context: { ...bed.services, actor: AT_THE_WINDOW },
    });
  }

  beforeEach(async () => {
    bed = await bootCommands();
  });

  afterEach(async () => {
    await bed.close();
  });

  it("keeps a choice for a scope and says what it inherits", async () => {
    await client().changeChoices({
      change: {
        type: "choose",
        scope: "default",
        keep: { conversations: 7 },
        send: { load: true },
      },
    });

    const { isReadable, scopes } = await client().choices();

    expect([isReadable, scopes.map(({ scope }) => scope)]).toEqual([
      true,
      ["default", "personal"],
    ]);
    expect(scopes[0]).toMatchObject({
      chosenKeep: ["conversations"],
      chosenSend: [{ kind: "load", sends: true }],
      keep: { conversations: 7, documentDays: 7 },
    });
    expect(scopes[1]).toMatchObject({
      chosenKeep: [],
      keep: { conversations: 7 },
    });
  });

  it("adds a rule on a name and refuses one that would match everything", async () => {
    await client().changeChoices({ change: { type: "save-rule", rule: RULE } });

    const { customRules } = await client().choices();
    const { error } = await safe(
      client().changeChoices({
        change: { type: "save-rule", rule: { ...RULE, pattern: "**" } },
      }),
    );

    expect(customRules).toEqual([{ ...RULE, id: expect.any(String) }]);
    expect(error).toMatchObject({ code: "DEVICE_STORAGE.PATTERN_REFUSED" });
  });

  it("tells the screens which part changed", async () => {
    const changes = await client().watchChanges({ after: 0 });
    const first = await changes.next();
    await client().changeChoices({
      change: { type: "device", settings: { atLimit: "stop" } },
    });
    const second = await changes.next();
    await changes.return?.();

    expect([first.value, second.value]).toMatchObject([
      { versions: { choices: 0 } },
      { versions: { choices: 1 } },
    ]);
  });

  it("previews a rule that removes nothing, and says by name that an organization is not connected", async () => {
    const preview = await client().previewRule({
      scope: "default",
      keep: { "run-code": 30 },
    });
    const { error: unknown } = await safe(
      client().sendCoverage({ orgId: ORG }),
    );

    expect(preview).toEqual({
      bytes: 0,
      count: 0,
      waits: false,
      leavesAt: null,
      items: [],
      stays: null,
      hidesSecrets: false,
    });
    expect(unknown).toMatchObject({ code: "SERVER.SESSION_ENDED" });
  });
});
