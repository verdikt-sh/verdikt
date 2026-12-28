import type { DocumentSettings } from "@repo/server-contract/document-path";
import {
  SYNC_REFUSAL_CODES,
  type SyncRefusalCode,
} from "@repo/server-contract/errors";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";

import {
  type AutomationSaveMutation,
  AutomationSaveReader,
} from "~/sync/domain/mutation/automation-save.mutation";
import {
  type CommentSaveMutation,
  CommentSaveReader,
} from "~/sync/domain/mutation/comment-save.mutation";
import {
  type CommentThreadResolveMutation,
  CommentThreadResolveReader,
} from "~/sync/domain/mutation/comment-thread-resolve.mutation";
import {
  type CommentThreadSaveMutation,
  CommentThreadSaveReader,
} from "~/sync/domain/mutation/comment-thread-save.mutation";
import {
  type DocumentSaveMutation,
  DocumentSaveReader,
} from "~/sync/domain/mutation/document-save.mutation";
import {
  type LabelNameSaveMutation,
  LabelNameSaveReader,
} from "~/sync/domain/mutation/label-name-save.mutation";
import {
  type TaskActivitySaveMutation,
  TaskActivitySaveReader,
} from "~/sync/domain/mutation/task-activity-save.mutation";
import {
  type TaskLabelMutation,
  TaskLabelReader,
} from "~/sync/domain/mutation/task-label.mutation";
import {
  type TaskSaveMutation,
  TaskSaveReader,
} from "~/sync/domain/mutation/task-save.mutation";

export type Mutation =
  | TaskSaveMutation
  | CommentThreadSaveMutation
  | CommentThreadResolveMutation
  | CommentSaveMutation
  | DocumentSaveMutation
  | TaskActivitySaveMutation
  | AutomationSaveMutation
  | TaskLabelMutation
  | LabelNameSaveMutation;

export type MutationReading =
  | { mutation: Mutation; refusal: null }
  | { mutation: null; refusal: SyncRefusalCode };

interface MutationReader {
  read(args: unknown): Mutation | null;
}

export class MutationRegistry {
  readonly #readers: ReadonlyMap<string, MutationReader>;

  public constructor(documents: DocumentSettings) {
    this.#readers = new Map<string, MutationReader>([
      [SYNC_MUTATION_NAMES.TASK_SAVE, new TaskSaveReader()],
      [SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE, new CommentThreadSaveReader()],
      [
        SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE,
        new CommentThreadResolveReader(),
      ],
      [SYNC_MUTATION_NAMES.COMMENT_SAVE, new CommentSaveReader()],
      [SYNC_MUTATION_NAMES.DOCUMENT_SAVE, new DocumentSaveReader(documents)],
      [SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE, new TaskActivitySaveReader()],
      [SYNC_MUTATION_NAMES.AUTOMATION_SAVE, new AutomationSaveReader()],
      [SYNC_MUTATION_NAMES.TASK_LABEL, new TaskLabelReader()],
      [SYNC_MUTATION_NAMES.LABEL_NAME_SAVE, new LabelNameSaveReader()],
    ]);
  }

  public read(name: string, args: unknown): MutationReading {
    const reader = this.#readers.get(name) ?? null;
    if (reader === null) {
      return { mutation: null, refusal: SYNC_REFUSAL_CODES.UNKNOWN_MUTATION };
    }
    const mutation = reader.read(args);
    return mutation === null
      ? { mutation: null, refusal: SYNC_REFUSAL_CODES.INVALID_ARGUMENTS }
      : { mutation, refusal: null };
  }
}
