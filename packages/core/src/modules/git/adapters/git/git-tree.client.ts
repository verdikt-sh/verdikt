import { posix } from "node:path";

import { GatheredLoad } from "@repo/core/libs/async/gathered-load";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { LruMap } from "@repo/core/libs/cache/lru-map";
import {
  literalPath,
  literalPathInAnyCase,
  pathsIn,
  succeeded,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import {
  blobsOf,
  type GitTreeEntry,
  treeEntriesOf,
  insideOf,
  isExecutableEntry,
  isFileEntry,
  isLinkEntry,
  linkedPathOf,
  textOf,
} from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type { GitReadInvocation } from "@repo/core/modules/git/adapters/git/git-uncommitted.client";
import type {
  GitChangedFilesInput,
  GitPathsInput,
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

interface GitTreeAt extends GitRepositoryInput {
  commit: string;
}

const BLOBS_KEPT_MAX_BYTES = 32 * 1024 * 1024;
const BLOB_KEPT_MAX_BYTES = 1024 * 1024;
const LOADS_KEPT = 64;

const UNREAD = "unread";
const UNREAD_FILE: GitTreeBlob = { mode: "unread", bytes: null };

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

type Listing = Promise<GitTreeEntry[] | null>;

const PATHS_AT_ONCE = 500;
const SET_ASIDE_TAG = /^[a-zS] /u;
const TAG_LENGTH = 2;

const encoder = new TextEncoder();

function shownPath(shownAs: string, inside: string): string {
  if (shownAs === "") {
    return inside;
  }
  return inside === "" ? shownAs : posix.join(shownAs, inside);
}

class GitObjects {
  private readonly blobs = new LruMap<Uint8Array>(BLOBS_KEPT_MAX_BYTES);
  private readonly blobLoads = new LruMap<
    GatheredLoad<Uint8Array | typeof UNREAD>
  >(LOADS_KEPT);
  private readonly entryLoads = new LruMap<GatheredLoad<GitTreeEntry[]>>(
    LOADS_KEPT,
  );

  public constructor(private readonly reads: GitTreeReads) {}

  public async listing(
    { git, root, commit }: GitTreeAt,
    { paths, flags }: { paths: readonly string[]; flags: readonly string[] },
  ): Promise<GitTreeEntry[] | null> {
    const ran = await this.reads.read({
      git,
      args: [
        "ls-tree",
        ...flags,
        "-z",
        "--full-tree",
        commit,
        "--",
        ...paths.map(literalPath),
      ],
      cwd: root,
    });
    return succeeded(ran) ? treeEntriesOf(ran.output) : null;
  }

  public async entry(
    at: GitTreeAt,
    path: string,
  ): Promise<GitTreeEntry[] | null> {
    const key = [at.git, at.root, at.commit].join("\0");
    const load =
      this.entryLoads.get(key) ??
      new GatheredLoad((paths) => this.entriesOf(at, paths));
    this.entryLoads.set(key, { value: load, size: 1 });
    return load.load(path);
  }

  public async contents(
    { git, root }: GitRepositoryInput,
    objects: readonly string[],
  ): Promise<Map<string, Uint8Array> | null> {
    const key = [git, root].join("\0");
    const load =
      this.blobLoads.get(key) ??
      new GatheredLoad((asked) => this.blobsAt({ git, root }, asked));
    this.blobLoads.set(key, { value: load, size: 1 });
    const read = await Promise.all(
      objects.map(async (object) => ({
        object,
        bytes: this.blobs.get(object) ?? (await load.load(object)),
      })),
    );
    const contents = new Map<string, Uint8Array>();
    for (const { object, bytes } of read) {
      if (bytes === UNREAD) {
        return null;
      }
      if (bytes !== null) {
        contents.set(object, bytes);
      }
    }
    return contents;
  }

  private async entriesOf(
    at: GitTreeAt,
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, GitTreeEntry[]>> {
    const listed = await this.listing(at, { paths, flags: [] });
    if (listed === null) {
      return new Map();
    }
    const found = Map.groupBy(listed, ({ path }) => path);
    const entries = new Map<string, GitTreeEntry[]>();
    for (const path of paths) {
      const own =
        found.get(path) ?? (await this.hiddenEntry(at, { path, paths }));
      if (own !== null) {
        entries.set(path, own);
      }
    }
    return entries;
  }

  private async hiddenEntry(
    at: GitTreeAt,
    { path, paths }: { path: string; paths: readonly string[] },
  ): Promise<GitTreeEntry[] | null> {
    return paths.some((other) => other.startsWith(`${path}/`))
      ? this.listing(at, { paths: [path], flags: [] })
      : [];
  }

  private async blobsAt(
    { git, root }: GitRepositoryInput,
    objects: readonly string[],
  ): Promise<ReadonlyMap<string, Uint8Array | typeof UNREAD>> {
    const ran = await this.reads.read(
      { git, args: ["cat-file", "--batch"], cwd: root },
      { input: encoder.encode(`${objects.join("\n")}\n`) },
    );
    if (ran.truncated && objects.length > 1) {
      const middle = Math.ceil(objects.length / 2);
      const halves = await Promise.all(
        [objects.slice(0, middle), objects.slice(middle)].map((half) =>
          this.blobsAt({ git, root }, half),
        ),
      );
      return new Map(halves.flatMap((half) => [...half]));
    }
    if (!succeeded(ran)) {
      return new Map(objects.map((object) => [object, UNREAD]));
    }
    const read = blobsOf(ran.output);
    for (const [object, bytes] of read) {
      if (bytes.length <= BLOB_KEPT_MAX_BYTES) {
        this.blobs.set(object, { value: bytes.slice(), size: bytes.length });
      }
    }
    return read;
  }
}

export class GitTreeClient {
  private readonly listings = new LruMap<Listing>(LISTINGS_KEPT);
  private readonly objects: GitObjects;

  public constructor(private readonly reads: GitTreeReads) {
    this.objects = new GitObjects(reads);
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
    const blobs = await this.objects.contents(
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
    const listed = await this.listed(input, {
      key: `file\0${input.path}`,
      read: () => this.objects.entry(input, input.path),
    });
    if (listed === null) {
      return UNREAD_FILE;
    }
    const entry = listed.find((found) => found.path === input.path);
    if (entry === undefined) {
      return null;
    }
    if (!isFileEntry(entry)) {
      return { mode: isLinkEntry(entry) ? "link" : "other", bytes: null };
    }
    const blobs = await this.objects.contents(input, [entry.object]);
    const bytes = blobs?.get(entry.object);
    if (bytes === undefined) {
      return UNREAD_FILE;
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
  }: GitPathsInput): Promise<Set<string> | null> {
    return this.listedFiles(
      { git, root },
      {
        flags: ["--others", "--ignored", "--directory"],
        paths,
      },
    );
  }

  public async held({
    paths,
    ...repo
  }: GitPathsInput): Promise<Set<string> | null> {
    return this.eachBatch(paths, (some) =>
      this.listedFiles(repo, { flags: ["--cached", "--others"], paths: some }),
    );
  }

  public async setAside({
    paths,
    ...repo
  }: GitPathsInput): Promise<Set<string> | null> {
    const tagged = await this.eachBatch(paths, (some) =>
      this.listedFiles(repo, { flags: ["-v", "--cached"], paths: some }),
    );
    return (
      tagged &&
      new Set(
        [...tagged]
          .filter((line) => SET_ASIDE_TAG.test(line))
          .map((line) => line.slice(TAG_LENGTH)),
      )
    );
  }

  public async recased({
    commit,
    paths,
    git,
    root,
  }: GitChangedFilesInput): Promise<Set<string> | null> {
    const found = await this.eachBatch(paths, async (some) => {
      const ran = await this.reads.read({
        git,
        args: [
          "ls-files",
          "-z",
          "--cached",
          `--with-tree=${commit}`,
          "--",
          ...some.map(literalPathInAnyCase),
        ],
        cwd: root,
      });
      return succeeded(ran) ? new Set(pathsIn(ran)) : null;
    });
    if (found === null) {
      return null;
    }
    const byLowerCase = Map.groupBy(found, (path) => path.toLowerCase());
    return new Set(
      paths.filter((path) =>
        byLowerCase.get(path.toLowerCase())?.some((other) => other !== path),
      ),
    );
  }

  private async eachBatch(
    paths: readonly string[],
    read: (some: string[]) => Promise<Set<string> | null>,
  ): Promise<Set<string> | null> {
    const answers = await inBatches(
      Array.from({ length: Math.ceil(paths.length / PATHS_AT_ONCE) }, (_, at) =>
        paths.slice(at * PATHS_AT_ONCE, (at + 1) * PATHS_AT_ONCE),
      ),
      { size: 1, map: read },
    );
    const known = answers.filter((some) => some !== null);
    return known.length === answers.length
      ? new Set(known.flatMap((some) => [...some]))
      : null;
  }

  private async listedFiles(
    { git, root }: GitRepositoryInput,
    { flags, paths }: { flags: readonly string[]; paths: readonly string[] },
  ): Promise<Set<string> | null> {
    if (paths.length === 0) {
      return new Set();
    }
    const ran = await this.reads.read({
      git,
      args: [
        "ls-files",
        "-z",
        ...flags,
        "--exclude-standard",
        "--",
        ...paths.map(literalPath),
      ],
      cwd: root,
    });
    return succeeded(ran) ? new Set(pathsIn(ran)) : null;
  }

  private async visited(
    input: GitTreeFilesInput,
    { at, shownAs, links }: TreeVisit,
  ): Promise<{ files: FoundFile[]; links: TreeVisit[] } | null> {
    const listed = await this.listed(input, {
      key: `folder\0${at}`,
      read: () => this.objects.listing(input, { paths: [at], flags: ["-r"] }),
    });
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
    const targets = await this.objects.contents(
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
    { root, commit }: GitTreeAt,
    { key, read }: { key: string; read: () => Listing },
  ): Listing {
    const at = [root, commit, key].join("\0");
    const listing = this.listings.get(at) ?? read();
    if (!FULL_HASH.test(commit)) {
      return listing;
    }
    this.listings.set(at, { value: listing, size: 1 });
    const entries = await listing.catch((error: unknown) => {
      this.listings.delete(at);
      throw error;
    });
    if (entries === null) {
      this.listings.delete(at);
    }
    return entries;
  }
}
