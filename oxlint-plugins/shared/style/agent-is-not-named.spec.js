import { ok } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";

import { suite } from "../../kit/cases.js";
import {
  NAMES_ALLOWED,
  agentIsNotNamed as rule,
} from "./agent-is-not-named.js";

const web = "/repo/apps/web/src/features/session/components/session-bar.tsx";
const core =
  "/repo/packages/core/src/modules/session/services/session/x.service.ts";
const named = (text) => ({
  says: new RegExp(`\`${text}\` names one coding agent`),
});

suite(rule, {
  accepts: [
    {
      title: "a text that takes the name of the agent",
      file: web,
      source: "export const text = `${agent} stopped with an error.`;",
    },
    {
      title: "a text that names no agent",
      file: web,
      source: "export const Note = () => <p>The agent reads it.</p>;",
    },
    {
      title: "an import from the module of an agent, which another rule judges",
      file: core,
      source: 'import { x } from "@repo/core/modules/claude-code/x";',
    },
    {
      title: "an icon whose name holds the letters of an agent",
      file: web,
      source: 'import { CodeXml } from "lucide-react";',
    },
    {
      title: "the module of one agent",
      file: "/repo/packages/core/src/modules/codex/codex.service.ts",
      source: 'export const label = "Codex";',
    },
    {
      title: "a spec, which names the agent it plays",
      file: "/repo/apps/web/src/lib/messages.spec.tsx",
      source: 'export const label = "Claude Code";',
    },
    {
      title: "a script, which ships to nobody",
      file: "/repo/scripts/dev/run.mts",
      source: 'export const command = "claude";',
    },
  ],
  rejects: [
    {
      title: "a text of a screen",
      file: web,
      source: "export const Note = () => <p>Claude reads it.</p>;",
      problems: [named("Claude reads it.")],
    },
    {
      title: "a label",
      file: web,
      source: 'export const Box = () => <i aria-label="Codex account" />;',
      problems: [named("Codex account")],
    },
    {
      title: "a text with a value in it",
      file: web,
      source: "export const text = `Ask Claude about ${name}`;",
      problems: [named("Ask Claude about")],
    },
    {
      title: "a component named after an agent",
      file: web,
      source: "export function ClaudeIcon() { return null; }",
      problems: [named("ClaudeIcon")],
    },
    {
      title: "an error of the core",
      file: core,
      source: 'throw new Error("Claude Code is missing");',
      problems: [named("Claude Code is missing")],
    },
  ],
});

void describe("the files that may name an agent", () => {
  const tracked = execFileSync("git", ["ls-files", "--full-name", ":/"], {
    cwd: import.meta.dirname,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .map((file) => `/${file}`);
  for (const { files, reason } of NAMES_ALLOWED) {
    void it(`still hold ${reason}`, () => {
      ok(tracked.some((file) => new RegExp(files).test(file)));
    });
  }
});
