import { Injectable } from "@nestjs/common";
import type {
  AgentPermissionMode,
  AgentUnattendedRun,
  ClosingMessageReading,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import {
  closingMessageIn,
  skillPromptOf,
  unattendedInstructionOf,
} from "@repo/core/modules/agent-provider/domain/agent/unattended-run.catalog";
import {
  CODEX_AGENT,
  CODEX_SESSION_MARK,
} from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";
import {
  type CodexSpeedMark,
  speedMarkOf,
} from "@repo/core/modules/codex/domain/codex-speed/codex-speed.catalog";

export interface CodexStartOptions {
  messageFile: string;
  schemaFile: string;
  speed: CodexSpeedMark | null;
  settings: readonly string[];
}

const OWN_MODEL = "default";

const FINAL_MESSAGE = "the final message the output schema asks for";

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
    { messageFile, schemaFile, speed, settings }: CodexStartOptions,
  ): string[] {
    const { conversation } = run;
    const isNew = conversation.kind === "new";
    const instruction = this.instructionOf(run, isNew ? speed : null);
    const prompt = skillPromptOf(run);
    return [
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      run.lockedFolder === null
        ? SANDBOXES[run.permissionMode]
        : LOCKED_SANDBOX,
      ...(run.requestsFolder === null ? [] : ["--add-dir", run.requestsFolder]),
      ...(run.model === OWN_MODEL ? [] : ["-m", run.model]),
      "-c",
      `model_reasoning_effort=${JSON.stringify(run.effort)}`,
      ...(speed === null
        ? []
        : ["-c", `service_tier=${JSON.stringify(speed.tier)}`]),
      ...(isNew
        ? ["-c", `developer_instructions=${JSON.stringify(instruction)}`]
        : []),
      ...settings,
      "--output-schema",
      schemaFile,
      "-o",
      messageFile,
      ...this.earlierOf(conversation),
      isNew ? prompt : `${instruction}\n\n${prompt}`,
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

  public confinesOf(mode: AgentPermissionMode): AgentPermissionMode | null {
    return mode === "full-access" ? null : "auto";
  }

  private earlierOf(
    conversation: AgentUnattendedRun["conversation"],
  ): string[] {
    if (conversation.kind === "fork") {
      return ["fork", "--", conversation.from];
    }
    return conversation.kind === "resume" && conversation.id !== null
      ? ["resume", "--", conversation.id]
      : ["--"];
  }

  private instructionOf(
    run: AgentUnattendedRun,
    speed: CodexSpeedMark | null,
  ): string {
    return [
      unattendedInstructionOf(run, FINAL_MESSAGE),
      ...(speed === null ? [] : [speedMarkOf(speed)]),
      `${CODEX_SESSION_MARK}${run.runId}`,
    ].join("\n\n");
  }
}
