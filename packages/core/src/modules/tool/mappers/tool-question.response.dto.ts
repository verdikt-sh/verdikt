import type {
  HeldVersion,
  ToolAsker,
  ToolGiven,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  ToolConfirm,
  ToolLanguage,
  ToolLevel,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ToolDiff } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";

export type ToolAskResponseDto =
  | {
      kind: "trust";
      trust: "new" | "changed";
      language: ToolLanguage | null;
      content: string;
      diff: ToolDiff | null;
      helpers: string[];
      loadsOutside: boolean;
      secrets: string[];
      confirm: ToolConfirm;
      before: HeldVersion | null;
      changedInTask: boolean;
      changedBy: string | null;
      inRepoAtStart: boolean | null;
      newInCheckout: boolean;
      mayKeep: boolean;
    }
  | {
      kind: "confirm";
      confirm: Exclude<ToolConfirm, "none">;
      by: "step" | "tool";
      given: ToolGiven;
      defaults: string[];
    }
  | {
      kind: "secret";
      secret: string;
      lookedIn: ("settings" | "env-file")[];
      envFileUnreadable: boolean;
    };

export interface ToolQuestionResponseDto {
  id: string;
  callId: string;
  taskId: string;
  askedAt: string;
  caller: ToolAsker;
  by: string;
  repoId: string | null;
  name: string;
  level: ToolLevel;
  file: string;
  description: string | null;
  fingerprint: string;
  ask: ToolAskResponseDto;
}

export interface ToolQuestionsResponseDto {
  questions: ToolQuestionResponseDto[];
}
