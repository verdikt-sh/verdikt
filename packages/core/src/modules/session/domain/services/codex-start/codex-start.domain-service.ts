import { Injectable } from "@nestjs/common";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import {
  AGENT_DEFAULT_MODEL,
  CODEX_SESSION_MARK,
} from "@repo/core/modules/session/domain/session/agent.catalog";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";
import { z } from "zod";

export interface CodexStartOptions {
  messageFile: string;
  schemaFile: string;
  skillFile: string;
  lockedFolder: string | null;
  requestsFolder: string | null;
}

export interface CodexPromptInput {
  prompt: string;
  skillFile: string;
}

export interface ClosingMessage {
  reply: string;
  outputs: Record<string, string | null>;
}

export type ClosingMessageReading =
  | { message: ClosingMessage; problem: null }
  | { message: null; problem: string };

const UNATTENDED_NOTE =
  "Nobody is at the terminal of this run: no one answers a question or an approval. Do the whole step, then end with the final message the output schema asks for: reply holds your answer to the step, and outputs holds a value for each output of the step, or null for one you have no value for.";

const COMMAND_NOTE =
  "Only a question the `verdikt` command puts to the user is answered, in the app: the command waits for the answer.";

const SANDBOXES: Readonly<Record<SessionPermissionMode, string>> = {
  own: "workspace-write",
  ask: "workspace-write",
  "accept-edits": "workspace-write",
  auto: "workspace-write",
  "full-access": "danger-full-access",
};

const LOCKED_SANDBOX = "read-only";

const closingMessageSchema = z.object({
  reply: z.string(),
  outputs: z.record(z.string(), z.string().nullable()),
});

@Injectable()
export class CodexStartDomainService {
  public argumentsOf(
    session: SessionAggregate,
    {
      messageFile,
      schemaFile,
      skillFile,
      lockedFolder,
      requestsFolder,
    }: CodexStartOptions,
  ): string[] {
    return [
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      lockedFolder === null
        ? SANDBOXES[session.permissionMode]
        : LOCKED_SANDBOX,
      ...(requestsFolder === null ? [] : ["--add-dir", requestsFolder]),
      ...(session.model === AGENT_DEFAULT_MODEL ? [] : ["-m", session.model]),
      "-c",
      `model_reasoning_effort=${JSON.stringify(session.effort)}`,
      "-c",
      `developer_instructions=${JSON.stringify(this.instructionOf(session, requestsFolder !== null))}`,
      "--output-schema",
      schemaFile,
      "-o",
      messageFile,
      "--",
      this.promptOf({
        prompt: session.pendingPrompt ?? session.prompt,
        skillFile,
      }),
    ];
  }

  public promptOf({ prompt, skillFile }: CodexPromptInput): string {
    const call = prompt.split(/\s/u, 1)[0] ?? "";
    return `Follow the skill ${call}: its instructions are in ${skillFile}. Read that file first, then do what it says with what follows.\n\n${prompt}`;
  }

  public schemaOf(declared: readonly string[] | null): Record<string, unknown> {
    const keys = declared ?? [];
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
    if (text === null) {
      return { message: null, problem: "Codex wrote no closing message" };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { message: null, problem: "the closing message is not JSON" };
    }
    const read = closingMessageSchema.safeParse(parsed);
    return read.success
      ? { message: read.data, problem: null }
      : {
          message: null,
          problem: "the closing message does not follow its schema",
        };
  }

  private instructionOf(
    session: SessionAggregate,
    hasCommand: boolean,
  ): string {
    return [
      hasCommand ? COMMANDING_AGENT_INSTRUCTION : AGENT_INSTRUCTION,
      session.stepInstruction,
      hasCommand ? `${UNATTENDED_NOTE} ${COMMAND_NOTE}` : UNATTENDED_NOTE,
      `${CODEX_SESSION_MARK}${session.id}`,
    ]
      .filter((part) => part !== null)
      .join("\n\n");
  }
}
