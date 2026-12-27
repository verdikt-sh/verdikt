import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";

import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

const MIB = 1024 * 1024;

export interface ConversationStoreLimits {
  conversationBytes: number;
  toolResultsBytes: number;
  toolResultsFiles: number;
  storeBytes: number;
}

export const CONVERSATION_STORE_LIMITS: ConversationStoreLimits = {
  conversationBytes: 256 * MIB,
  toolResultsBytes: 256 * MIB,
  toolResultsFiles: 2000,
  storeBytes: 4 * 1024 * MIB,
};

export const TOOL_RESULTS_FOLDER = "tool-results";

export interface ConversationSource {
  conversationId: string;
  file: string;
  size: number;
  mtimeMs: number;
}

export function besideOf(place: ConversationPlace): string {
  return join(dirname(place.file), place.conversationId);
}

export function asideSuffix(): string {
  return `.aside-${randomUUID()}`;
}

export function toolResultsOf(place: ConversationPlace): string {
  return join(besideOf(place), TOOL_RESULTS_FOLDER);
}

export function toolResultsFit(
  sizes: readonly number[],
  limits: ConversationStoreLimits,
): boolean {
  const bytes = sizes.reduce((total, size) => total + size, 0);
  return (
    sizes.length <= limits.toolResultsFiles && bytes <= limits.toolResultsBytes
  );
}

export function isUnchanged(
  kept: ConversationSource | null,
  source: ConversationSource,
): boolean {
  return (
    kept !== null &&
    kept.conversationId === source.conversationId &&
    kept.file === source.file &&
    kept.size === source.size &&
    kept.mtimeMs === source.mtimeMs
  );
}
