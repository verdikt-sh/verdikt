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
import { GROK_AGENT } from "@repo/core/modules/grok/domain/grok-agent/grok-agent.catalog";
import {
  conversationArgumentsOf,
  pluginArgumentsOf,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";

export interface GrokStartOptions {
  pluginFolder: string | null;
  serversFolder: string | null;
}

const NO_SANDBOX = "off";

const SANDBOX = "workspace";

const LOCKED_SANDBOX = "read-only";

const SANDBOXES: Readonly<Record<AgentPermissionMode, string>> = {
  own: SANDBOX,
  ask: SANDBOX,
  "accept-edits": SANDBOX,
  auto: SANDBOX,
  "full-access": NO_SANDBOX,
};

@Injectable()
export class GrokStartDomainService {
  public argumentsOf(
    run: AgentUnattendedRun,
    { pluginFolder, serversFolder }: GrokStartOptions,
  ): string[] {
    const sandbox = this.sandboxOf(run);
    const instruction = unattendedInstructionOf(
      run,
      this.finalMessageOf(run.outputs),
    );
    const prompt = skillPromptOf(run);
    const isNew = run.conversation.kind === "new";
    return [
      ...conversationArgumentsOf(run.conversation),
      "--permission-mode",
      "bypassPermissions",
      ...(sandbox === NO_SANDBOX ? [] : ["--sandbox", sandbox]),
      ...pluginArgumentsOf(run.conversation, pluginFolder),
      ...(serversFolder === null || !isNew ? [] : ["--add-dir", serversFolder]),
      ...(isNew ? ["--rules", instruction] : []),
      "--single",
      isNew ? prompt : `${instruction}\n\n${prompt}`,
    ];
  }

  public sandboxOf({
    lockedFolder,
    permissionMode,
  }: Pick<AgentUnattendedRun, "lockedFolder" | "permissionMode">): string {
    return lockedFolder === null ? SANDBOXES[permissionMode] : LOCKED_SANDBOX;
  }

  public closingMessageOf(text: string | null): ClosingMessageReading {
    return closingMessageIn(
      text === null ? null : this.objectIn(text),
      GROK_AGENT.label,
    );
  }

  public confinesOf(mode: AgentPermissionMode): AgentPermissionMode | null {
    return mode === "full-access" ? null : "auto";
  }

  private finalMessageOf(keys: readonly string[]): string {
    const shape = JSON.stringify({
      reply: "<your answer to the step>",
      outputs: Object.fromEntries(keys.map((key) => [key, "<text, or null>"])),
    });
    return `a final message that is one JSON object and nothing else, with no text around it and no code fence: ${shape}`;
  }

  private objectIn(text: string): string {
    const from = text.indexOf("{");
    const to = text.lastIndexOf("}");
    return from === -1 || to < from ? text : text.slice(from, to + 1);
  }
}
