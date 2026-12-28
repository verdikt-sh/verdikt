import { VersionedJsonException } from "@repo/core/libs/exceptions/exception";
import {
  DARK_THEMES,
  LIGHT_THEMES,
} from "@repo/core/libs/themes/theme-ids.gen";
import {
  isPreferenceName,
  PREFERENCE_CATALOG,
  PREFERENCE_NAMES,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

describe("PREFERENCE_CATALOG", () => {
  it("keeps the choices of each agent but the one the plain preferences hold", () => {
    const choice = {
      model: "default",
      effort: null,
      permissionMode: "own",
      fastMode: false,
    };
    const { agentChoices } = PREFERENCE_CATALOG;

    expect(agentChoices.decode(agentChoices.encode({ codex: choice }))).toEqual(
      { codex: choice },
    );
    expect(() => agentChoices.encode({ claude: choice })).toThrow(ZodError);
    expect(() => agentChoices.encode({ "No agent": choice })).toThrow(ZodError);
  });

  it("keeps the choices of every agent when one holds an effort a newer version wrote", () => {
    const { agentChoices } = PREFERENCE_CATALOG;
    const choice = {
      model: "gpt-5.5",
      effort: "high" as const,
      permissionMode: "ask" as const,
      fastMode: false,
    };
    const stored = agentChoices.encode({ codex: choice, grok: choice });

    expect(agentChoices.decode(stored.replace("high", "boundless"))).toEqual({
      codex: choice,
      grok: choice,
    });
  });

  it("lists the mode, System by default, the light and the dark theme, Light and Dark by default, the Open in list, empty by default, the first launch, pending by default, the local identity, none until minted, the identity of each attached organisation, none until attached, the current organisation, Personal by default, the agent, the first installed one by default, the default agent, the first installed one until chosen, the choices of each other agent, every notification kind and its sound, on by default, the report a problem defaults, an agent, gh and the recent actions, the load sharing, none until the member says yes, and the shortcuts, unchanged by default", () => {
    expect(PREFERENCE_NAMES).toEqual([
      "theme",
      "lightTheme",
      "darkTheme",
      "openIn",
      "firstLaunch",
      "localIdentity",
      "organisationIdentities",
      "currentOrganisation",
      "lastRepo",
      "model",
      "effort",
      "permissionMode",
      "fastMode",
      "agent",
      "defaultAgent",
      "agentChoices",
      "notifyReplyFinished",
      "notifyNeedsYou",
      "notifyFlows",
      "notifyComments",
      "notifyStorage",
      "notificationSound",
      "reportWriter",
      "reportPostsWithGh",
      "reportAttachesActions",
      "loadSharing",
      "shortcuts",
      "serverUpdates",
    ]);
    expect(PREFERENCE_CATALOG.localIdentity.defaultValue).toBeNull();
    expect(PREFERENCE_CATALOG.organisationIdentities.defaultValue).toEqual({});
    expect(PREFERENCE_CATALOG.currentOrganisation.defaultValue).toBeNull();
    expect(PREFERENCE_CATALOG.theme.defaultValue).toBe("system");
    expect(PREFERENCE_CATALOG.lightTheme.defaultValue).toBe("light");
    expect(PREFERENCE_CATALOG.darkTheme.defaultValue).toBe("dark");
    expect(PREFERENCE_CATALOG.agent.defaultValue).toBeNull();
    expect(PREFERENCE_CATALOG.defaultAgent.defaultValue).toBeNull();
    expect(PREFERENCE_CATALOG.agentChoices.defaultValue).toEqual({});
    expect(PREFERENCE_CATALOG.openIn.defaultValue).toEqual([]);
    expect(PREFERENCE_CATALOG.firstLaunch.defaultValue).toBe("pending");
    expect(PREFERENCE_CATALOG.notifyReplyFinished.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.notifyNeedsYou.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.notifyFlows.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.notifyComments.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.notifyStorage.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.notificationSound.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.reportWriter.defaultValue).toBe("agent");
    expect(PREFERENCE_CATALOG.reportPostsWithGh.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.reportAttachesActions.defaultValue).toBe(true);
    expect(PREFERENCE_CATALOG.loadSharing.defaultValue).toBeNull();
    expect(PREFERENCE_CATALOG.shortcuts.defaultValue).toEqual({});
  });

  it("stores the shortcuts the user changed or cleared, and refuses a malformed chord", () => {
    const chord = {
      key: "j",
      code: "KeyJ",
      match: "key",
      meta: true,
      alt: false,
      shift: false,
      ctrl: false,
    } as const;
    const { shortcuts } = PREFERENCE_CATALOG;
    const changed = {
      darwin: { "command-menu": [chord], find: [] },
      linux: { settings: [chord] },
    };

    expect(shortcuts.decode(shortcuts.encode(changed))).toEqual(changed);
    expect(shortcuts.isDefault({})).toBe(true);
    expect(shortcuts.isDefault(changed)).toBe(false);
    for (const value of [
      { win32: {} },
      { darwin: { find: [{ ...chord, match: "shape" }] } },
      { darwin: { find: [{ ...chord, code: "" }] } },
    ]) {
      expect(() => shortcuts.decode(JSON.stringify({ v: 1, value }))).toThrow(
        VersionedJsonException,
      );
    }
  });

  it("stores a first launch that is done, and refuses any other value", () => {
    const stored = PREFERENCE_CATALOG.firstLaunch.encode("done");

    expect(PREFERENCE_CATALOG.firstLaunch.decode(stored)).toBe("done");
    expect(PREFERENCE_CATALOG.firstLaunch.isDefault("pending")).toBe(true);
    expect(() =>
      PREFERENCE_CATALOG.firstLaunch.decode('{"v":1,"value":"later"}'),
    ).toThrow(VersionedJsonException);
  });

  it("stores the Open in list, apps and commands, and reads it back", () => {
    const list = [
      { kind: "command", id: "c1", name: "tmux", command: "tmux -c {path}" },
      { kind: "app", id: "zed", hidden: true },
    ] as const;

    const stored = PREFERENCE_CATALOG.openIn.encode(list);

    expect(PREFERENCE_CATALOG.openIn.decode(stored)).toEqual(list);
    expect(PREFERENCE_CATALOG.openIn.isDefault([])).toBe(true);
    expect(PREFERENCE_CATALOG.openIn.isDefault(list)).toBe(false);
  });

  it("refuses a stored command without its command", () => {
    expect(() =>
      PREFERENCE_CATALOG.openIn.decode(
        '{"v":1,"value":[{"kind":"command","id":"c1","name":"tmux","command":""}]}',
      ),
    ).toThrow(VersionedJsonException);
  });

  it("stores a local identity of two UUIDs, and refuses one that is not", () => {
    const identity = {
      orgId: "0190a3c2-7b1e-7c00-8000-000000000001",
      owner: "0190a3c2-7b1e-7c00-8000-000000000002",
    };

    const stored = PREFERENCE_CATALOG.localIdentity.encode(identity);

    expect(PREFERENCE_CATALOG.localIdentity.decode(stored)).toEqual(identity);
    expect(PREFERENCE_CATALOG.localIdentity.isDefault(null)).toBe(true);
    expect(() =>
      PREFERENCE_CATALOG.localIdentity.decode(
        '{"v":1,"value":{"orgId":"org","owner":"me"}}',
      ),
    ).toThrow(VersionedJsonException);
  });

  it("chooses no last repo, Opus, a high effort and the user's own Claude Code settings until the user picks", () => {
    expect(PREFERENCE_CATALOG.lastRepo.defaultValue).toBeNull();
    expect(PREFERENCE_CATALOG.model.defaultValue).toBe("opus");
    expect(PREFERENCE_CATALOG.effort.defaultValue).toBe("high");
    expect(PREFERENCE_CATALOG.permissionMode.defaultValue).toBe("own");
    expect(PREFERENCE_CATALOG.fastMode.defaultValue).toBe(false);
  });

  it("stores the last repo, the model, the effort, the permission mode and the fast mode, and reads them back", () => {
    const repo = "0190a3c2-7b1e-7c00-8000-0000000000aa";

    expect(
      PREFERENCE_CATALOG.lastRepo.decode(
        PREFERENCE_CATALOG.lastRepo.encode(repo),
      ),
    ).toBe(repo);
    expect(
      PREFERENCE_CATALOG.model.decode(PREFERENCE_CATALOG.model.encode("haiku")),
    ).toBe("haiku");
    expect(
      PREFERENCE_CATALOG.effort.decode(PREFERENCE_CATALOG.effort.encode("max")),
    ).toBe("max");
    expect(
      PREFERENCE_CATALOG.permissionMode.decode(
        PREFERENCE_CATALOG.permissionMode.encode("accept-edits"),
      ),
    ).toBe("accept-edits");
    expect(
      PREFERENCE_CATALOG.fastMode.decode(
        PREFERENCE_CATALOG.fastMode.encode(true),
      ),
    ).toBe(true);
    expect(PREFERENCE_CATALOG.fastMode.isDefault(false)).toBe(true);
  });

  it("keeps any model id Claude Code takes, an alias, a variant or a full name, trimmed", () => {
    for (const model of [
      "fable",
      "opus[1m]",
      "opusplan",
      "claude-opus-5-5",
      "us.anthropic.claude-sonnet-5-5-v1:0",
      "claude-haiku-5@20261001",
    ]) {
      expect(
        PREFERENCE_CATALOG.model.decode(PREFERENCE_CATALOG.model.encode(model)),
      ).toBe(model);
    }
    expect(PREFERENCE_CATALOG.model.encode("  sonnet ")).toBe(
      '{"v":1,"value":"sonnet"}',
    );
    expect(
      PREFERENCE_CATALOG.effort.decode(
        PREFERENCE_CATALOG.effort.encode("xhigh"),
      ),
    ).toBe("xhigh");
  });

  it("refuses a model id that is empty, too long, starts like a flag or holds a blank", () => {
    for (const model of ["", "   ", "x".repeat(201), "--resume", "opus 1m"]) {
      expect(() => PREFERENCE_CATALOG.model.encode(model)).toThrow(ZodError);
      expect(() =>
        PREFERENCE_CATALOG.model.decode(JSON.stringify({ v: 1, value: model })),
      ).toThrow(VersionedJsonException);
    }
    expect(PREFERENCE_CATALOG.model.encode("x".repeat(200))).toContain("x");
  });

  it("refuses a stored last repo, effort, permission mode or fast mode it does not know", () => {
    for (const [name, stored] of [
      ["lastRepo", '{"v":1,"value":"platform"}'],
      ["effort", '{"v":1,"value":"extreme"}'],
      ["permissionMode", '{"v":1,"value":"bypass"}'],
      ["fastMode", '{"v":1,"value":"on"}'],
    ] as const) {
      expect(() => PREFERENCE_CATALOG[name].decode(stored)).toThrow(
        VersionedJsonException,
      );
    }
  });

  it("stores a theme in a versioned envelope and reads it back", () => {
    const stored = PREFERENCE_CATALOG.theme.encode("dark");

    expect(stored).toBe('{"v":1,"value":"dark"}');
    expect(PREFERENCE_CATALOG.theme.decode(stored)).toBe("dark");
  });

  it("refuses a stored theme that is not one of the three", () => {
    expect(() =>
      PREFERENCE_CATALOG.theme.decode('{"v":1,"value":"sepia"}'),
    ).toThrow(VersionedJsonException);
  });

  it("refuses a stored theme it does not know, or of the other mode", () => {
    for (const [name, stored] of [
      ["lightTheme", '{"v":1,"value":"sepia"}'],
      ["lightTheme", '{"v":1,"value":"nord"}'],
      ["darkTheme", '{"v":1,"value":"paper"}'],
    ] as const) {
      expect(() => PREFERENCE_CATALOG[name].decode(stored)).toThrow(
        VersionedJsonException,
      );
    }
  });

  it("tells the default apart from a chosen value", () => {
    expect(PREFERENCE_CATALOG.theme.isDefault("system")).toBe(true);
    expect(PREFERENCE_CATALOG.theme.isDefault("light")).toBe(false);
  });

  it("knows a preference by its name, and nothing else", () => {
    expect(isPreferenceName("theme")).toBe(true);
    expect(isPreferenceName("fontSize")).toBe(false);
    expect(isPreferenceName("toString")).toBe(false);
  });

  it.each([
    ["theme", ["system", "light", "dark"]],
    ["lightTheme", LIGHT_THEMES],
    ["darkTheme", DARK_THEMES],
    ["firstLaunch", ["pending", "done"]],
    ["effort", ["low", "medium", "high", "xhigh", "max"]],
    ["permissionMode", ["own", "ask", "accept-edits", "auto", "full-access"]],
    ["reportWriter", ["agent", "as-is"]],
    ["model", ["x"]],
  ] as const)("keeps every choice of %s and reads it back", (name, choices) => {
    const definition = PREFERENCE_CATALOG[name];

    expect(
      choices.map((choice) => definition.decode(definition.encode(choice))),
    ).toEqual(choices);
  });

  it.each([
    [{ kind: "app", id: "", hidden: false }],
    [{ kind: "app", id: "zed", hidden: false, name: "Zed" }],
    [{ kind: "command", id: "", name: "tmux", command: "tmux" }],
    [{ kind: "command", id: "c1", name: "", command: "tmux" }],
    [{ kind: "script", id: "c1" }],
  ])("refuses a stored Open in entry such as %j", (entry) => {
    expect(() =>
      PREFERENCE_CATALOG.openIn.decode(
        JSON.stringify({ v: 1, value: [entry] }),
      ),
    ).toThrow(VersionedJsonException);
  });

  it("reads the writer of a report kept as Claude as an agent", () => {
    const { reportWriter } = PREFERENCE_CATALOG;

    expect(reportWriter.decode('{"v":1,"value":"claude"}')).toBe("agent");
    expect(reportWriter.decode('{"v":1,"value":"as-is"}')).toBe("as-is");
    expect(reportWriter.encode("agent")).toBe('{"v":2,"value":"agent"}');
    expect(() => reportWriter.read("codex")).toThrow(ZodError);
  });
});
