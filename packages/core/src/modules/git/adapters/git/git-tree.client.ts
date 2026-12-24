import { posix } from "node:path";

import { LruMap } from "@repo/core/libs/cache/lru-map";
import { succeeded } from "@repo/core/modules/git/adapters/git/git-output.mapper";
import {
  blobsOf,
  type GitTreeEntry,
  insideOf,
  isExecutableEntry,
  isFileEntry,
  isLinkEntry,
  linkedPathOf,
  textOf,
  treeEntriesOf,
} from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import type {
  GitIgnoredInput,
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
  source: string;
  executable: boolean;
  object: string;
}

const MAX_LINKS = 4;
const LINK_MAX_BYTES = 4096;

const FULL_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const LISTINGS_KEPT = 512;
const BLOBS_KEPT_MAX_BYTES = 32 * 1024 * 1024;
const BLOB_KEPT_MAX_BYTES = 1024 * 1024;

type Listing = Promise<GitTreeEntry[] | null>;

const NONE_IGNORED = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function shownPath(shownAs: string, inside: string): string {
  if (shownAs === "") {
    return inside;
  }
  return inside === "" ? shownAs : posix.join(shownAs, inside);
}

export class GitTreeClient {
  private readonly listings = new LruMap<Listing>(LISTINGS_KEPT);
  private readonly blobs = new LruMap<Uint8Array>(BLOBS_KEPT_MAX_BYTES);

  public constructor(private readonly reads: GitTreeReads) {}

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
    return found.map(({ path, source, object, executable }) => {
      const bytes = blobs.get(object) ?? new Uint8Array();
      return {
        path,
        source,
        text: textOf(bytes, input.maxBytes),
        bytes,
        executable,
      };
    });
  }

  public async file(input: GitTreeFileInput): Promise<GitTreeBlob | null> {
    const listed = await this.listed(input, { path: input.path, flags: [] });
    const entry = listed?.find((found) => found.path === input.path);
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

  public async ignored({
    git,
    root,
    paths,
  }: GitIgnoredInput): Promise<Set<string> | null> {
    const ran = await this.reads.read(
      { git, args: ["check-ignore", "--stdin", "-z"], cwd: root },
      { input: encoder.encode(paths.map((path) => `${path}\0`).join("")) },
    );
    if (ran.exit.code === NONE_IGNORED) {
      return new Set();
    }
    return succeeded(ran)
      ? new Set(
          decoder
            .decode(ran.output)
            .split("\0")
            .filter((path) => path !== ""),
        )
      : null;
  }

  private async visited(
    input: GitTreeFilesInput,
    { at, shownAs, links }: TreeVisit,
  ): Promise<{ files: FoundFile[]; links: TreeVisit[] } | null> {
    const listed = await this.listed(input, { path: at, flags: ["-r"] });
    if (listed === null) {
      return null;
    }
    const entries = listed.flatMap((entry) => {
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
        .map((entry) => ({
          path: entry.shown,
          source: entry.path,
          object: entry.object,
          executable: isExecutableEntry(entry),
        })),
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

  private async listed(
    { git, root, commit }: GitRepositoryInput & { commit: string },
    { path, flags }: { path: string; flags: readonly string[] },
  ): Listing {
    const args = [...flags, "-z", "--full-tree", commit, "--", path];
    const key = [root, ...args].join("\0");
    const listing =
      this.listings.get(key) ??
      this.reads
        .read({ git, args: ["ls-tree", ...args], cwd: root })
        .then((ran) => (succeeded(ran) ? treeEntriesOf(ran.output) : null));
    if (!FULL_HASH.test(commit)) {
      return listing;
    }
    this.listings.set(key, { value: listing, size: 1 });
    const entries = await listing.catch((error: unknown) => {
      this.listings.delete(key);
      throw error;
    });
    if (entries === null) {
      this.listings.delete(key);
    }
    return entries;
  }

  private async objects(
    { git, root }: GitRepositoryInput,
    objects: readonly string[],
  ): Promise<Map<string, Uint8Array> | null> {
    const contents = new Map<string, Uint8Array>();
    const missing = new Set<string>();
    for (const object of objects) {
      const kept = this.blobs.get(object);
      if (kept === null) {
        missing.add(object);
      } else {
        contents.set(object, kept);
      }
    }
    if (missing.size === 0) {
      return contents;
    }
    const ran = await this.reads.read(
      { git, args: ["cat-file", "--batch"], cwd: root },
      { input: encoder.encode(`${[...missing].join("\n")}\n`) },
    );
    if (!succeeded(ran)) {
      return null;
    }
    for (const [object, bytes] of blobsOf(ran.output)) {
      contents.set(object, bytes);
      if (bytes.length <= BLOB_KEPT_MAX_BYTES) {
        this.blobs.set(object, { value: bytes.slice(), size: bytes.length });
      }
    }
    return contents;
  }
}
