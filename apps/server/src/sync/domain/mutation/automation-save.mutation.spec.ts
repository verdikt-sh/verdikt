import {
  SYNC_AUTOMATION_INPUT_MAX,
  SYNC_LAUNCH_TEXT_MAX,
  SYNC_NAME_MAX,
  SYNC_TRIGGER_MAX,
} from "@repo/server-contract/sync.contract";
import { describe, expect, it } from "vitest";

import { AutomationSaveReader } from "~/sync/domain/mutation/automation-save.mutation";

const AUTOMATION_ID = "01970000-0000-7000-8000-000000000001";

function automation(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: AUTOMATION_ID,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    name: "Client report",
    flowLevel: "project",
    flowName: "report",
    repoName: "website",
    repoRemote: "github.com/acme/website",
    launchText: null,
    inputs: { client: "acme" },
    secretInputs: ["token"],
    cron: "0 8 * * *",
    enabled: true,
    deviceId: "device-1",
    takeOvers: 0,
    ...overrides,
  };
}

describe("an automation.save mutation", () => {
  const reader = new AutomationSaveReader();

  it("reads an automation and targets its row, under no parent", () => {
    expect(reader.read(automation())).toEqual({
      name: "automation.save",
      args: automation(),
      target: { table: "automation_copy", id: AUTOMATION_ID },
      parent: null,
    });
  });

  it("drops what an automation never sends, a visibility included", () => {
    expect(
      reader.read(
        automation({
          visibility: "organization",
          checkedUntil: "2026-11-01T10:00:00.000Z",
          pausedReason: "input-missing",
        }),
      )?.args,
    ).toEqual(automation());
  });

  it("keeps a flow level it does not know as it came, for the apps that know it", () => {
    expect(
      reader.read(automation({ flowLevel: "organisation" }))?.args.flowLevel,
    ).toBe("organisation");
  });

  it("tells a trigger that was removed from one an older app does not name", () => {
    expect(reader.read(automation({ trigger: null }))?.args).toHaveProperty(
      "trigger",
      null,
    );
    expect(reader.read(automation())?.args).not.toHaveProperty("trigger");
  });

  it("keeps a trigger as it came, one of a kind only later apps know included", () => {
    for (const trigger of [
      { kind: "tool", tool: { level: "personal", name: "ready" }, later: 1 },
      { kind: "webhook", path: "/ready" },
    ]) {
      expect(reader.read(automation({ trigger }))?.args.trigger).toEqual(
        trigger,
      );
    }
  });

  it("refuses a trigger that names no kind or is longer than the server keeps", () => {
    expect(reader.read(automation({ trigger: { tool: "ready" } }))).toBeNull();
    expect(
      reader.read(
        automation({
          trigger: { kind: "tool", values: "v".repeat(SYNC_TRIGGER_MAX) },
        }),
      ),
    ).toBeNull();
  });

  it("refuses a value for an input its own arguments call secret", () => {
    expect(
      reader.read(automation({ inputs: { client: "acme", token: "s3cret" } })),
    ).toBeNull();
  });

  it("refuses a name, a launch text or an answer longer than the server keeps, and an automation no installation runs", () => {
    expect(
      reader.read(automation({ name: "n".repeat(SYNC_NAME_MAX + 1) })),
    ).toBeNull();
    expect(
      reader.read(
        automation({
          inputs: { client: "a".repeat(SYNC_AUTOMATION_INPUT_MAX + 1) },
        }),
      ),
    ).toBeNull();
    expect(
      reader.read(
        automation({ launchText: "a".repeat(SYNC_LAUNCH_TEXT_MAX + 1) }),
      ),
    ).toBeNull();
    expect(reader.read(automation({ deviceId: "" }))).toBeNull();
  });
});
