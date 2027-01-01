import { storageChangeOf } from "@repo/host/command/storage-setting";
import { describe, expect, it } from "vitest";

const ORG = "0190a3c2-7b1e-7c00-8000-00000000a001";

function asked(words: string, scope = "default") {
  const [setting = "", value = ""] = words.split(" ");
  return storageChangeOf({ setting, value, scope });
}

describe("storageChangeOf", () => {
  it.each([
    ["maxBytes 20GB", { maxBytes: 20_000_000_000 }],
    ["maxBytes none", { maxBytes: null }],
    ["atLimit stop", { atLimit: "stop" }],
    ["removeAgentFiles on", { removeAgentFiles: true }],
  ])("reads %s as a setting of the device", (words, settings) => {
    expect(asked(words)).toEqual({ type: "device", settings });
  });

  it.each([
    ["documentDays 30", { keep: { documentDays: 30 }, send: {} }],
    ["conversations forever", { keep: { conversations: null }, send: {} }],
    ["ahead none", { keep: { ahead: "none" }, send: {} }],
    ["send-costs off", { keep: {}, send: { costs: false } }],
  ])("reads %s as a choice of the scope", (words, choice) => {
    expect(asked(words, ORG)).toEqual({
      type: "choose",
      scope: ORG,
      ...choice,
    });
  });

  it("goes back to the default with inherit", () => {
    expect(asked("send-load inherit", "personal")).toEqual({
      type: "inherit",
      scope: "personal",
      keep: [],
      send: ["load"],
    });
  });

  it.each([
    {
      words: "colour red",
      scope: "default",
      message: /The settings are: maxBytes/u,
    },
    {
      words: "documentDays 12",
      scope: "default",
      message: /does not take "12"/u,
    },
    {
      words: "send-costs maybe",
      scope: "default",
      message: /does not take "maybe"/u,
    },
    { words: "atLimit stop", scope: "personal", message: /whole device/u },
  ])("refuses $words for $scope", ({ words, scope, message }) => {
    expect(() => asked(words, scope)).toThrow(message);
  });
});
