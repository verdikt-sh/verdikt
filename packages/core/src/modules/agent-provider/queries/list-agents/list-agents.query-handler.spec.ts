import { QueryBus } from "@nestjs/cqrs";
import { ListAgentsQuery } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.query";
import { bootAgentProviders } from "@repo/core/test-utils/agent-provider-testing";
import { expect, it } from "vitest";

it("lists each agent with its names, what installs it and what it can do", async () => {
  const module = await bootAgentProviders();

  const { agents } = await module.get(QueryBus).execute(new ListAgentsQuery());

  expect(
    agents.map(({ id, label, command, capabilities }) => ({
      id,
      label,
      command,
      capabilities,
    })),
  ).toEqual([
    {
      id: "claude",
      label: "Claude Code",
      command: "claude",
      capabilities: [
        "sessions",
        "models",
        "status",
        "steps",
        "resume",
        "locks-folder",
        "command",
        "skills",
        "accounts",
        "print",
        "cost",
      ],
    },
    {
      id: "codex",
      label: "Codex",
      command: "codex",
      capabilities: [
        "sessions",
        "models",
        "status",
        "steps",
        "resume",
        "locks-folder",
        "command",
        "skills",
        "accounts",
        "sign-in",
        "print",
        "cost",
      ],
    },
    {
      id: "grok",
      label: "Grok",
      command: "grok",
      capabilities: [
        "sessions",
        "models",
        "status",
        "steps",
        "resume",
        "command",
        "skills",
        "accounts",
        "sign-in",
        "print",
        "cost",
      ],
    },
  ]);
  expect(agents.map(({ id, skillSign }) => [id, skillSign])).toEqual([
    ["claude", "/"],
    ["codex", "$"],
    ["grok", "/"],
  ]);
  await module.close();
});
