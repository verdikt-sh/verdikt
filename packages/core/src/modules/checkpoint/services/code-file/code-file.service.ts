import { Injectable } from "@nestjs/common";
import type {
  CodeFile,
  CodeFileInput,
} from "@repo/core/modules/checkpoint/domain/checkpoint/run-code.types";
import { CheckpointTakingService } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import {
  GitService,
  type GitTreeBlob,
} from "@repo/core/modules/git/git.service";

type Side =
  | { kind: "text"; text: string }
  | Exclude<CodeFile, { kind: "text" }>;

export const CODE_FILE_MAX_BYTES = 1024 * 1024;
export const CODE_FILE_MAX_LINES = 20_000;

const NEW_LINE = 10;

function isLong(bytes: Uint8Array): boolean {
  let lines = 0;
  for (const byte of bytes) {
    if (byte === NEW_LINE) {
      lines += 1;
    }
  }
  return lines > CODE_FILE_MAX_LINES;
}

function sideOf(blob: GitTreeBlob | null): Side {
  if (blob === null) {
    return { kind: "text", text: "" };
  }
  if (blob.mode === "link" || blob.mode === "other") {
    return { kind: "no-content" };
  }
  const { bytes } = blob;
  if (bytes === null) {
    return { kind: "large" };
  }
  if (bytes.includes(0)) {
    return { kind: "binary" };
  }
  return isLong(bytes)
    ? { kind: "large" }
    : { kind: "text", text: new TextDecoder().decode(bytes) };
}

@Injectable()
export class CodeFileService {
  public constructor(
    private readonly git: GitService,
    private readonly taking: CheckpointTakingService,
  ) {}

  public async between({
    taskId,
    from,
    to,
    path,
  }: CodeFileInput): Promise<CodeFile | null> {
    const workspace = await this.taking.workspaceOf(taskId);
    if (workspace === null) {
      return null;
    }
    const { root } = workspace;
    const commits = [from, to];
    const known = await Promise.all(
      commits.map((revision) => this.git.commitOf({ root, revision })),
    );
    if (known.includes(null)) {
      return null;
    }
    const [before = null, after = null] = await Promise.all(
      commits.map((commit) =>
        this.git.treeFile({
          root,
          commit,
          path,
          maxBytes: CODE_FILE_MAX_BYTES,
        }),
      ),
    );
    if (before === null && after === null) {
      return null;
    }
    const [old, next] = [sideOf(before), sideOf(after)];
    if (old.kind !== "text") {
      return old;
    }
    return next.kind === "text"
      ? { kind: "text", before: old.text, after: next.text }
      : next;
  }
}
