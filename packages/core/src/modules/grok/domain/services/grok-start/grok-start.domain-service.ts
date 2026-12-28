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
import { GROK_AGENT } from "@repo/core/modules/grok/domain/grok-agent/grok-agent.catalog";

const SANDBOX = ["--sandbox", "workspace"];

const LOCKED_SANDBOX = ["--sandbox", "read-only"];

const SANDBOXES: Readonly<Record<AgentPermissionMode, readonly string[]>> = {
  own: SANDBOX,
  ask: SANDBOX,
  "accept-edits": SANDBOX,
  auto: SANDBOX,
  "full-access": [],
};

@Injectable()
export class GrokStartDomainService {
  public argumentsOf(run: AgentUnattendedRun): string[] {
    return [
      "--session-id",
      run.runId,
      "--permission-mode",
      "bypassPermissions",
      ...(run.lockedFolder === null
        ? SANDBOXES[run.permissionMode]
        : LOCKED_SANDBOX),
      "--rules",
      `${run.instruction}\n\n${this.closingNoteOf(run.outputs)}`,
      "--single",
      skillPromptOf(run),
    ];
  }

  public closingMessageOf(text: string | null): ClosingMessageReading {
    return closingMessageIn(
      text === null ? null : this.objectIn(text),
      GROK_AGENT.label,
    );
  }

  private closingNoteOf(keys: readonly string[]): string {
    const shape = JSON.stringify({
      reply: "<your answer to the step>",
      outputs: Object.fromEntries(keys.map((key) => [key, "<text, or null>"])),
    });
    return `Nobody is at the terminal of this run: no one answers a question or an approval. Do the whole step, then end with a final message that is one JSON object and nothing else, with no text around it and no code fence: ${shape}. reply holds your answer to the step, and outputs holds a text for each output of the step, or null for one you have no value for.`;
  }

  private objectIn(text: string): string {
    const from = text.indexOf("{");
    const to = text.lastIndexOf("}");
    return from === -1 || to < from ? text : text.slice(from, to + 1);
  }
}
