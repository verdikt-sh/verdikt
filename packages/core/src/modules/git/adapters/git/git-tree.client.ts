import { join, posix } from "node:path";

import {
  lines,
  succeeded,
  text,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import {
  blobsOf,
  insideOf,
  isFileEntry,
  isLinkEntry,
  linkedPathOf,
  textOf,
  treeEntriesOf,
} from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import type {
  GitBaseRef,
  GitRepositoryInput,
  GitTreeBlob,
  GitTreeFile,
  GitTreeFileInput,
  GitTreeFilesInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export interface GitTreeReads {
  read(
    invocation: GitReadInvocation,
    options?: { input?: Uint8Array },
  ): Promise<RunOutput>;
}

interface TreeVisit {
  at: string;
  shownAs: string;
  links: number;
}

interface FoundFile {
  path: string;
  object: string;
}

const BASE_HEAD = "refs/remotes/origin/HEAD";
const REMOTES_PREFIX = "refs/remotes/";
const MAX_LINKS = 4;
const LINK_MAX_BYTES = 4096;

const encoder = new TextEncoder();

function shownPath(shownAs: string, inside: string): string {
  if (shownAs === "") {
    return inside;
  }
  return inside === "" ? shownAs : posix.join(shownAs, inside);
}

export class GitTreeClient {
  public constructor(private readonly reads: GitTreeReads) {}

  public async baseRef({
    git,
    root,
  }: GitRepositoryInput): Promise<GitBaseRef | null> {
    const pointed = await this.reads.read({
      git,
      args: ["symbolic-ref", "--quiet", BASE_HEAD],
      cwd: root,
    });
    const ref = succeeded(pointed) ? text(pointed.output) : "";
    if (!ref.startsWith(REMOTES_PREFIX)) {
      return null;
    }
    const ran = await this.reads.read({
      git,
      args: [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
        `${ref}^{commit}`,
      ],
      cwd: root,
    });
    const [commonDir, commit] = succeeded(ran) ? lines(ran) : [];
    if (commonDir === undefined || commit === undefined) {
      return null;
    }
    return {
      name: ref.slice(REMOTES_PREFIX.length),
      commit,
      refFile: join(commonDir, ref),
    };
  }

  public async files(input: GitTreeFilesInput): Promise<GitTreeFile[] | null> {
    const found: FoundFile[] = [];
    const visits: TreeVisit[] = [{ at: input.folder, shownAs: "", links: 0 }];
    for (let visit = visits.shift(); visit; visit = visits.shift()) {
      const listed = await this.visited(input, visit);
      if (listed === null) {
        return null;
      }
      found.push(...listed.files);
      visits.push(...listed.links);
    }
    const blobs = await this.objects(
      input,
      found.map((file) => file.object),
    );
    if (blobs === null) {
      return null;
    }
    return found.map((file) => ({
      path: file.path,
      text: textOf(blobs.get(file.object) ?? new Uint8Array(), input.maxBytes),
    }));
  }

  public async file(input: GitTreeFileInput): Promise<GitTreeBlob | null> {
    const ran = await this.reads.read({
      git: input.git,
      args: ["ls-tree", "-z", "--full-tree", input.commit, "--", input.path],
      cwd: input.root,
    });
    const entry = succeeded(ran)
      ? treeEntriesOf(ran.output).find((found) => found.path === input.path)
      : undefined;
    if (entry === undefined) {
      return null;
    }
    if (!isFileEntry(entry)) {
      return { mode: isLinkEntry(entry) ? "link" : "other", bytes: null };
    }
    const blobs = await this.objects(input, [entry.object]);
    const bytes = blobs?.get(entry.object);
    if (bytes === undefined) {
      return null;
    }
    return {
      mode: "file",
      bytes: bytes.length > input.maxBytes ? null : bytes,
    };
  }

  private async visited(
    input: GitTreeFilesInput,
    { at, shownAs, links }: TreeVisit,
  ): Promise<{ files: FoundFile[]; links: TreeVisit[] } | null> {
    const ran = await this.reads.read(
      {
        git: input.git,
        args: ["ls-tree", "-r", "-z", "--full-tree", input.commit, "--", at],
        cwd: input.root,
      },
      {},
    );
    if (!succeeded(ran)) {
      return null;
    }
    const entries = treeEntriesOf(ran.output).flatMap((entry) => {
      const inside = insideOf(at, entry.path);
      return inside === null
        ? []
        : [{ ...entry, shown: shownPath(shownAs, inside) }];
    });
    const linked = entries.filter(
      (entry) => isLinkEntry(entry) && links < MAX_LINKS,
    );
    const targets = await this.objects(
      input,
      linked.map((entry) => entry.object),
    );
    if (targets === null) {
      return null;
    }
    return {
      files: entries
        .filter((entry) => isFileEntry(entry) && input.keep(entry.shown))
        .map((entry) => ({ path: entry.shown, object: entry.object })),
      links: linked.flatMap((entry) => {
        const target = linkedPathOf(
          entry.path,
          textOf(targets.get(entry.object) ?? new Uint8Array(), LINK_MAX_BYTES),
        );
        return target === null
          ? []
          : [{ at: target, shownAs: entry.shown, links: links + 1 }];
      }),
    };
  }

  private async objects(
    { git, root }: GitRepositoryInput,
    objects: readonly string[],
  ): Promise<Map<string, Uint8Array> | null> {
    const wanted = [...new Set(objects)];
    if (wanted.length === 0) {
      return new Map();
    }
    const ran = await this.reads.read(
      { git, args: ["cat-file", "--batch"], cwd: root },
      { input: encoder.encode(`${wanted.join("\n")}\n`) },
    );
    return succeeded(ran) ? blobsOf(ran.output) : null;
  }
}
