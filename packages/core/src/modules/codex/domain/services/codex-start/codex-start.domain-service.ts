import { Injectable } from "@nestjs/common";
import type {
  AgentPermissionMode,
  AgentUnattendedRun,
  ClosingMessageReading,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import {
  closingMessageIn,
  skillPromptOf,
} from "@repo/core/modules/agent-provider/domain/agent/unattended-run.catalog";
import { CODEX_AGENT } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";

export interface CodexStartOptions {
  messageFile: string;
  schemaFile: string;
}

const OWN_MODEL = "default";

const UNATTENDED_NOTE =
  "Nobody is at the terminal of this run: no one answers a question or an approval. Do the whole step, then end with the final message the output schema asks for: reply holds your answer to the step, and outputs holds a value for each output of the step, or null for one you have no value for.";

const SANDBOXES: Readonly<Record<AgentPermissionMode, string>> = {
  own: "workspace-write",
  ask: "workspace-write",
  "accept-edits": "workspace-write",
  auto: "workspace-write",
  "full-access": "danger-full-access",
};

const LOCKED_SANDBOX = "read-only";

@Injectable()
export class CodexStartDomainService {
  public argumentsOf(
    run: AgentUnattendedRun,
    { messageFile, schemaFile }: CodexStartOptions,
  ): string[] {
    return [
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      run.lockedFolder === null
        ? SANDBOXES[run.permissionMode]
        : LOCKED_SANDBOX,
      ...(run.model === OWN_MODEL ? [] : ["-m", run.model]),
      "-c",
      `model_reasoning_effort=${JSON.stringify(run.effort)}`,
      "-c",
      `developer_instructions=${JSON.stringify(`${run.instruction}\n\n${UNATTENDED_NOTE}`)}`,
      "--output-schema",
      schemaFile,
      "-o",
      messageFile,
      "--",
      skillPromptOf(run),
    ];
  }

  public schemaOf(keys: readonly string[]): Record<string, unknown> {
    return {
      type: "object",
      additionalProperties: false,
      required: ["reply", "outputs"],
      properties: {
        reply: { type: "string" },
        outputs: {
          type: "object",
          additionalProperties: false,
          required: [...keys],
          properties: Object.fromEntries(
            keys.map((key) => [key, { type: ["string", "null"] }]),
          ),
        },
      },
    };
  }

  public closingMessageOf(text: string | null): ClosingMessageReading {
    return closingMessageIn(text, CODEX_AGENT.label);
  }
}
