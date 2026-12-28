import type { AgentPrintRequest } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  type CodexListedModel,
  type CodexSettings,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { FAKE_CODEX_MODELS } from "@repo/core/modules/codex/adapters/codex-cli/fake-codex-cli.adapter";
import { type CodexBed, codexBed } from "@repo/core/test-utils/codex-testing";
import { beforeEach, describe, expect, it } from "vitest";

const REQUEST: AgentPrintRequest = {
  size: "small",
  system: "Write a title.",
  answerLanguage: "English",
  prompt: "Fix the login",
  timeoutMs: 1000,
  queue: "title",
  env: {},
  maxBytes: 200,
  isolated: false,
  signal: null,
};

function listed(slug: string): CodexListedModel[] {
  return FAKE_CODEX_MODELS.slice(0, 1).map((model) => ({ ...model, slug }));
}

describe("CodexPrintService", () => {
  let bed: CodexBed;

  beforeEach(() => {
    bed = codexBed();
    bed.cli.models = ["gpt-6-astra", "gpt-5.6-luna", "gpt-5.5"].flatMap(listed);
  });

  function answer(change: Partial<AgentPrintRequest> = {}) {
    const { print } = bed.service.agent();
    return print?.answer({ ...REQUEST, ...change });
  }

  function models(): (string | null)[] {
    return bed.cli.prints.map(({ model }) => model);
  }

  function setUp(change: Partial<CodexSettings>): void {
    bed.cli.settings = bed.cli.settings && { ...bed.cli.settings, ...change };
  }

  it("writes a title with the cheapest model Codex offers, in the language asked", async () => {
    setUp({ credentialStore: "keyring" });
    bed.cli.answers = [{ kind: "answered", text: "Login fix" }];

    await expect(answer()).resolves.toBe("Login fix");

    expect(bed.service.agent().print?.writesTitles).toBe(true);
    expect(bed.cli.prints).toEqual([
      expect.objectContaining({
        model: "gpt-5.6-luna",
        system: "Write a title.\n\nAnswer in English.",
        prompt: "Fix the login",
        credentialStore: "keyring",
      }),
    ]);
  });

  it("writes a report with the model Codex takes by itself", async () => {
    bed.cli.answers = [{ kind: "answered", text: "# Report" }];

    await expect(answer({ size: "medium" })).resolves.toBe("# Report");

    expect(models()).toEqual([null]);
  });

  it("goes on with the model Codex takes by itself when the account has not the cheapest, and asks that one no more", async () => {
    bed.cli.answers = [
      { kind: "refused" },
      { kind: "answered", text: "One" },
      { kind: "answered", text: "Two" },
    ];

    await expect(answer()).resolves.toBe("One");
    await expect(answer()).resolves.toBe("Two");

    expect(models()).toEqual(["gpt-5.6-luna", null, null]);
  });

  it("keeps the cheapest model when both were refused, as with no network", async () => {
    bed.cli.answers = [
      { kind: "refused" },
      { kind: "refused" },
      { kind: "answered", text: "One" },
    ];

    await expect(answer()).resolves.toBeNull();
    await expect(answer()).resolves.toBe("One");

    expect(models()).toEqual(["gpt-5.6-luna", null, "gpt-5.6-luna"]);
  });

  it("asks nothing more once a print was stopped", async () => {
    bed.cli.answers = [{ kind: "stopped" }];

    await expect(answer()).resolves.toBeNull();

    expect(models()).toEqual(["gpt-5.6-luna"]);
  });

  it("sends nothing to OpenAI for a user whose Codex talks to another server", async () => {
    setUp({ ownServer: true });

    await expect(answer()).resolves.toBeNull();

    expect(bed.cli.prints).toEqual([]);
  });

  it("sends nothing while the settings of the user cannot be read", async () => {
    bed.cli.settings = null;

    await expect(answer()).resolves.toBeNull();

    expect(bed.cli.prints).toEqual([]);
  });

  it("answers nothing without Codex", async () => {
    bed.shell.runnables.clear();

    await expect(answer()).resolves.toBeNull();
  });
});
