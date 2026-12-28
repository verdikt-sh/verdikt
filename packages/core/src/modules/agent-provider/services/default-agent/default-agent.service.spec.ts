import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { DefaultAgentService } from "@repo/core/modules/agent-provider/services/default-agent/default-agent.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { FAKE_CODEX } from "@repo/core/test-utils/codex-testing";
import {
  bootTaskCreation,
  NO_CLAUDE,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it } from "vitest";

const NO_AGENT_CHOSEN = null;

describe("DefaultAgentService", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function boot({
    claude,
    codex,
  }: {
    claude: boolean;
    codex: boolean;
  }): Promise<void> {
    bed = await bootTaskCreation({ overrides: claude ? [] : [NO_CLAUDE] });
    if (codex) {
      bed.shell.runnables.add(FAKE_CODEX);
    }
  }

  function choose(agent: string | null): Promise<void> {
    return bed.module.get(PreferenceService).set("defaultAgent", agent);
  }

  function read(): Promise<string> {
    return bed.module.get(DefaultAgentService, { strict: false }).read();
  }

  it.each([
    { claude: true, codex: true, chosen: NO_AGENT_CHOSEN, reads: "claude" },
    { claude: false, codex: true, chosen: NO_AGENT_CHOSEN, reads: "codex" },
    { claude: true, codex: true, chosen: "codex", reads: "codex" },
    { claude: true, codex: false, chosen: "codex", reads: "claude" },
    { claude: true, codex: true, chosen: "later", reads: "claude" },
    { claude: false, codex: false, chosen: "codex", reads: "claude" },
  ])(
    "is $reads when claude is there: $claude, codex: $codex, and $chosen is chosen",
    async ({ claude, codex, chosen, reads }) => {
      await boot({ claude, codex });
      await choose(chosen);

      await expect(read()).resolves.toBe(reads);
    },
  );

  it("follows an agent installed since the last reading", async () => {
    await boot({ claude: true, codex: false });
    await choose("codex");
    await expect(read()).resolves.toBe("claude");

    bed.shell.runnables.add(FAKE_CODEX);

    await expect(read()).resolves.toBe("codex");
  });

  it("writes the reports with the default agent", async () => {
    await boot({ claude: true, codex: true });
    await choose("codex");

    const printer = await bed.module
      .get(AgentProviderService, { strict: false })
      .printer();

    expect(printer?.description.id).toBe("codex");
  });
});
