import type { FlowConversationPurpose } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowCopySource {
  file: string;
  shown: string;
  dir: string;
  scripts: string[];
}

export interface FlowTarget {
  id: string;
  name: string;
  level: NewFlowLevel;
  purpose: FlowConversationPurpose;
  repoId: string | null;
  dir: string;
  file: string;
  shown: string;
  scripts: string[];
  skills: string[];
  before: string | null;
  copy: FlowCopySource | null;
}
