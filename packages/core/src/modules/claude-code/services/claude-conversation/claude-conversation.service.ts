import { basename, dirname, join } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  AgentConversation,
  AgentSidePlace,
  CarriedConversation,
  ConversationMessage,
  MessageUsage,
  TranscriptMessage,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  messageSaidIn,
  transcriptMessageOf,
} from "@repo/core/modules/claude-code/adapters/claude-code/transcript-message.mapper";
import { messageUsageOf } from "@repo/core/modules/claude-code/adapters/claude-code/transcript-usage.mapper";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const PROJECTS_FOLDER = "projects";
const CONVERSATION_EXTENSION = ".jsonl";
const SIDE_FOLDERS = ["tool-results", "subagents"] as const;

function sidePlacesOf(file: string): AgentSidePlace[] {
  const beside = join(dirname(file), basename(file, CONVERSATION_EXTENSION));
  return SIDE_FOLDERS.map((name) => ({
    name,
    folder: join(beside, name),
    needed: [],
    databases: [],
    leftOut: [],
    mentioned: null,
  }));
}

@Injectable()
export class ClaudeConversationService implements AgentConversation {
  public readonly namedBy = "verdikt";

  public readonly unhookedIn = null;

  public readonly continuesFromServer = true;

  public readonly sidePlaces = sidePlacesOf;

  public constructor(
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public folder(): string {
    return join(
      this.shellEnvironment.claudeCodeFolder().folder,
      PROJECTS_FOLDER,
    );
  }

  public carriedTo(folder: string, file: string): CarriedConversation {
    return {
      file: join(folder, basename(dirname(file)), basename(file)),
      folders: [],
    };
  }

  public isNamed(inside: readonly string[], conversationId: string): boolean {
    return (
      inside.length === 2 &&
      inside[1] === `${conversationId}${CONVERSATION_EXTENSION}`
    );
  }

  public turnIn(line: string): TranscriptMessage | null {
    return transcriptMessageOf(line);
  }

  public saidIn(line: string): ConversationMessage | null {
    return messageSaidIn(line);
  }

  public usageIn(line: string): MessageUsage | null {
    return messageUsageOf(line);
  }
}
