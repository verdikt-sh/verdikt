import { suite } from "../../kit/cases.js";
import { agentIsReadByCapability as rule } from "./agent-is-read-by-capability.js";

const web = "/repo/apps/web/src/features/session/components/session-bar.tsx";
const named = (name) => ({
  says: new RegExp(`\`"${name}"\` names one coding agent`),
});

suite(rule, {
  accepts: [
    {
      title: "a capability the agent declares",
      file: web,
      source: 'export const shown = agent.capabilities.includes("status");',
    },
    {
      title: "two agents compared with each other",
      file: web,
      source: "export const same = session.agent === chosen.id;",
    },
    {
      title: "the author of a report, which is no agent of a session",
      file: web,
      source: 'export const written = writer === "claude";',
    },
    {
      title: "the id of something else",
      file: web,
      source: 'export const first = task.id === "first";',
    },
    {
      title: "a catalogue of the core, which keeps what a name meant once",
      file: "/repo/packages/core/src/modules/friction/domain/friction/friction-agent.catalog.ts",
      source: "export const own = agent.id === TASK_AGENT;",
    },
    {
      title: "an agent that says nothing",
      file: web,
      source: 'export const silent = agent === "";',
    },
    {
      title: "a spec, which names the agent it plays",
      file: "/repo/packages/core/src/modules/session/session.service.spec.ts",
      source: 'const codex = views.find((view) => view.agent === "codex");',
    },
  ],
  rejects: [
    {
      title: "the agent of a session",
      file: web,
      source: 'export const once = session.agent === "codex";',
      problems: [named("codex")],
    },
    {
      title: "an agent compared with a constant that holds its name",
      file: web,
      source: "export const own = agent.id === TASK_AGENT;",
      problems: [{ says: /`TASK_AGENT` holds the name of one coding agent/ }],
    },
    {
      title: "an agent compared the other way round",
      file: web,
      source: 'export const other = "claude" !== agentId;',
      problems: [named("claude")],
    },
    {
      title: "the id of an agent, behind an optional chain",
      file: web,
      source: 'export const own = session?.agent?.id === "claude";',
      problems: [named("claude")],
    },
    {
      title: "each named case of a switch",
      file: web,
      source:
        'switch (agent) {\n  case "claude":\n  case "codex":\n    break;\n  default:\n}',
      problems: [
        { ...named("claude"), line: 2 },
        { ...named("codex"), line: 3 },
      ],
    },
  ],
});
