import { createHash } from "node:crypto";
import { posix } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventLoopPace } from "@repo/core/libs/async/event-loop-pace";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { LruMap } from "@repo/core/libs/cache/lru-map";
import { SCRIPT_MAX_BYTES, strictUtf8 } from "@repo/core/libs/fs/script-file";
import { comparePaths } from "@repo/core/libs/paths/path-order";
import { hasShebang } from "@repo/core/libs/text/shebang";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
  type ToolFileAsk,
  type ToolFileEntry,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import {
  type ShownScript,
  ToolApprovalDomainService,
} from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import { ToolNeighbourDomainService } from "@repo/core/modules/tool/domain/services/tool-neighbour/tool-neighbour.domain-service";
import type {
  ReadTool,
  ToolFileContent,
  ToolHeader,
  ToolHelper,
  ToolRunner,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export const TOOLS_FOLDER = ".verdikt/tools";

interface ReadScript {
  runner: ToolRunner;
  header: ToolHeader;
}

interface KeptFile {
  version: string | null;
  read: ToolFileContent | null;
  script: ReadScript | null;
}

interface KeptFingerprint {
  key: string;
  fingerprint: string;
}

interface KeptFolder {
  files: Map<string, KeptFile>;
  fingerprints: Map<string, KeptFingerprint>;
  tools: ReadTool[];
}

interface Script {
  path: string;
  real: string;
  content: string;
  version: string;
  modifiedAt: Date;
  read: ReadScript;
}

interface CommittedFolder {
  root: string;
  commit: string;
  folder: string;
}

type ReadFiles = (
  asked: readonly ToolFileAsk[],
) => Promise<ReadonlyMap<string, ToolFileContent>>;

const KEPT_FOLDERS = 32;
const KEPT_COMMITS = 64;
const SHEBANG_BYTES = 2;
const COMMITTED_AT = new Date(0);
interface SharedHelpers {
  used: ToolHelper[];
  key: string;
  textOf: (script: ShownScript) => string;
}

const LONGEST_WORK_MS = 8;
const OUTSIDE: ToolFileContent = { kind: "hidden", why: "link", sha256: null };
const PACKAGES: ToolFileContent = {
  kind: "hidden",
  why: "packages",
  sha256: null,
};

function committedContent(
  bytes: Uint8Array,
  as: ToolFileAsk["as"],
): ToolFileContent | null {
  const start = Buffer.from(bytes.subarray(0, SHEBANG_BYTES));
  if (as === "maybe-script" && !hasShebang(start.toString("latin1"))) {
    return null;
  }
  const isTooBig = bytes.length > SCRIPT_MAX_BYTES;
  const content = isTooBig ? null : strictUtf8(bytes);
  return content === null || content.includes("\0")
    ? {
        kind: "hidden",
        why: isTooBig ? "too-big" : "not-text",
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }
    : { kind: "text", content };
}

function isUnreadable(read: ToolFileContent | null): boolean {
  return read?.kind === "hidden" && read.why === "unreadable";
}

@Injectable()
export class ToolFolderReadService {
  private readonly kept = new LruMap<KeptFolder>(KEPT_FOLDERS);
  private readonly committed = new LruMap<readonly ReadTool[]>(KEPT_COMMITS);
  private readonly turns = new KeyedQueue();
  private readonly pace = new EventLoopPace(LONGEST_WORK_MS);

  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly names: ToolNameDomainService,
    private readonly headers: ToolHeaderDomainService,
    private readonly languages: ToolLanguageDomainService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly neighbours: ToolNeighbourDomainService,
    private readonly trust: TrustService,
    private readonly repos: RepoService,
  ) {}

  public keeps(path: string): boolean {
    return this.names.kindOf(path) !== "ignored";
  }

  public read(folder: string): Promise<readonly ReadTool[]> {
    return this.turns.run(folder, () => this.readInTurn(folder));
  }

  public readAt(at: CommittedFolder): Promise<readonly ReadTool[] | null> {
    const key = JSON.stringify([at.root, at.commit, at.folder]);
    return this.turns.run(key, async () => {
      const known = this.committed.get(key);
      if (known !== null) {
        return known;
      }
      const tools = await this.committedIn(at);
      if (tools !== null) {
        this.committed.set(key, { value: tools, size: 1 });
      }
      return tools;
    });
  }

  private async committedIn(
    at: CommittedFolder,
  ): Promise<readonly ReadTool[] | null> {
    const found = await this.repos.baseFiles({
      ...at,
      keep: (path) => this.keeps(path),
      maxBytes: 0,
    });
    if (found === null) {
      return null;
    }
    const bytes = new Map(found.map((file) => [file.path, file.bytes]));
    const inside = `${at.folder}/`;
    const entries = found.map(({ path, source }): ToolFileEntry => {
      const isOutside = !source.startsWith(inside);
      return {
        path,
        real: isOutside ? path : source.slice(inside.length),
        version: at.commit,
        modifiedAt: COMMITTED_AT,
        isOutside,
      };
    });
    const files = await this.filesOf(
      (asked) =>
        Promise.resolve(
          new Map(
            asked.flatMap(({ path, as }) => {
              const content = committedContent(
                bytes.get(path) ?? new Uint8Array(),
                as,
              );
              return content === null ? [] : [[path, content]];
            }),
          ),
        ),
      { entries, before: null },
    );
    return (await this.toolsOf({ entries, files, before: null })).tools;
  }

  private async readInTurn(folder: string): Promise<readonly ReadTool[]> {
    const before = this.kept.get(folder);
    const entries = await this.disk.scan({
      folder,
      keep: (path) => this.keeps(path),
      isClosed: (path) => this.names.isPackages(path),
    });
    if (before !== null && this.isSame(before, entries)) {
      return before.tools;
    }
    const files = await this.filesOf(
      (asked) => this.disk.read({ folder, files: asked }),
      { entries, before },
    );
    const { tools, fingerprints } = await this.toolsOf({
      entries,
      files,
      before,
    });
    this.kept.set(folder, { value: { files, fingerprints, tools }, size: 1 });
    return tools;
  }

  private isSame(
    { files }: KeptFolder,
    entries: readonly ToolFileEntry[],
  ): boolean {
    return (
      files.size === entries.length &&
      entries.every(({ path, version }) => files.get(path)?.version === version)
    );
  }

  private async filesOf(
    readFiles: ReadFiles,
    {
      entries,
      before,
    }: { entries: readonly ToolFileEntry[]; before: KeptFolder | null },
  ): Promise<Map<string, KeptFile>> {
    const files = new Map<string, KeptFile>();
    const asked: ToolFileAsk[] = [];
    for (const { path, version, isOutside } of entries) {
      const known = before?.files.get(path) ?? null;
      const kind = this.names.kindOf(path);
      if (known?.version === version) {
        files.set(path, known);
      } else if (kind === "packages") {
        files.set(path, { version, read: PACKAGES, script: null });
      } else if (kind === "ignored") {
        files.set(path, { version, read: null, script: null });
      } else if (isOutside) {
        files.set(path, { version, read: OUTSIDE, script: null });
      } else {
        files.set(path, { version, read: null, script: null });
        asked.push({ path, as: kind });
      }
    }
    if (asked.length > 0) {
      const read = await readFiles(asked);
      for (const { path, as } of asked) {
        const file = files.get(path);
        const content = read.get(path) ?? null;
        if (file !== undefined) {
          const version = isUnreadable(content) ? null : file.version;
          files.set(path, this.fileOf(path, { version, as, read: content }));
          await this.pace.breathe();
        }
      }
    }
    return files;
  }

  private fileOf(
    path: string,
    {
      version,
      as,
      read,
    }: {
      version: string | null;
      as: ToolFileAsk["as"];
      read: ToolFileContent | null;
    },
  ): KeptFile {
    if (as === "helper" || as === "module" || read?.kind !== "text") {
      return { version, read, script: null };
    }
    const { content } = read;
    const extension = this.names.extensionOf(path);
    return {
      version,
      read,
      script: {
        runner: this.languages.languageOf({ extension, content }),
        header: this.headers.read(content),
      },
    };
  }

  private async toolsOf({
    entries,
    files,
    before,
  }: {
    entries: readonly ToolFileEntry[];
    files: ReadonlyMap<string, KeptFile>;
    before: KeptFolder | null;
  }): Promise<Pick<KeptFolder, "tools" | "fingerprints">> {
    const scripts: Script[] = [];
    const helpers: ToolHelper[] = [];
    const beside: ToolHelper[] = [];
    for (const { path, real, version, modifiedAt } of entries) {
      const { read = null, script = null } = files.get(path) ?? {};
      if (script !== null && read?.kind === "text") {
        const { content } = read;
        scripts.push({
          path,
          real,
          content,
          version,
          modifiedAt,
          read: script,
        });
      }
      if (read !== null) {
        (this.isHelper(path) ? helpers : beside).push({ path, read });
      }
    }
    const shared = this.names.sharedNames(scripts.map(({ path }) => path));
    const helpersOf = this.helpersAmong({
      helpers,
      beside,
      reals: new Map(entries.map(({ path, real }) => [path, real])),
    });
    const known = new Map<string, SharedHelpers>();
    const fingerprints = new Map<string, KeptFingerprint>();
    const tools: ReadTool[] = [];
    for (const script of scripts.toSorted((a, b) =>
      comparePaths(a.path, b.path),
    )) {
      const { path, real, content, modifiedAt, read } = script;
      const name = this.names.nameOf(path);
      const same = shared.get(name) ?? [path];
      if (same[0] !== path) {
        continue;
      }
      const used = helpersOf(script);
      const paths = JSON.stringify(used.map((helper) => helper.path));
      const shown = known.get(paths) ?? this.sharedOf(used, files);
      known.set(paths, shown);
      const print = this.fingerprintOf(script, { shown, before });
      fingerprints.set(path, print);
      tools.push({
        name,
        path,
        real,
        files: same,
        content,
        modifiedAt,
        runner: read.runner,
        header: read.header,
        problem: this.problemOf(name, { files: same, header: read.header }),
        helpers: shown.used,
        fingerprint: print.fingerprint,
      });
      await this.pace.breathe();
    }
    return { tools, fingerprints };
  }

  private isHelper(path: string): boolean {
    const kind = this.names.kindOf(path);
    return kind === "helper" || kind === "packages";
  }

  private helpersAmong({
    helpers,
    beside,
    reals,
  }: {
    helpers: readonly ToolHelper[];
    beside: readonly ToolHelper[];
    reals: ReadonlyMap<string, string>;
  }): (script: Script) => ToolHelper[] {
    const byFolder = this.approvals.byFolder(helpers);
    const mentionedBy = this.neighbours.among([...helpers, ...beside]);
    const once = (script: Script, found: readonly ToolHelper[]) => {
      const seen = new Set([script.real]);
      return found.filter(({ path }) => {
        const real = reals.get(path) ?? path;
        const isNew = !seen.has(real);
        seen.add(real);
        return isNew;
      });
    };
    return (script) => {
      const { path, real } = script;
      const own = once(script, [
        ...this.approvals.helpersOf(path, byFolder),
        ...(real === path ? [] : this.approvals.helpersOf(real, byFolder)),
      ]);
      const mentioned = mentionedBy({
        script,
        helpers: own,
        folders: [...new Set([posix.dirname(path), posix.dirname(real)])],
      });
      return once(script, [...own, ...mentioned]).toSorted((a, b) =>
        comparePaths(a.path, b.path),
      );
    };
  }

  private sharedOf(
    used: ToolHelper[],
    files: ReadonlyMap<string, KeptFile>,
  ): SharedHelpers {
    return {
      used,
      key: JSON.stringify(
        used.map(({ path }) => [path, files.get(path)?.version]),
      ),
      textOf: this.approvals.textWith(used),
    };
  }

  private fingerprintOf(
    { path, content, version }: Script,
    { shown, before }: { shown: SharedHelpers; before: KeptFolder | null },
  ): KeptFingerprint {
    const key = JSON.stringify([version, shown.key]);
    const known = before?.fingerprints.get(path) ?? null;
    return known?.key === key
      ? known
      : {
          key,
          fingerprint: this.trust.fingerprintOf(
            shown.textOf({ path, content }),
          ),
        };
  }

  private problemOf(
    name: string,
    { files, header }: { files: readonly string[]; header: ToolHeader },
  ): ReadTool["problem"] {
    if (files.length > 1) {
      const named = files.map((file) => `\`${posix.basename(file)}\``);
      return {
        reason: `${named.slice(0, -1).join(", ")} and ${named.at(-1) ?? ""} have the same name. Keep one.`,
        line: null,
      };
    }
    if (this.names.isReserved(name)) {
      return {
        reason: `\`${name.split("/", 1)[0] ?? ""}\` is a page of Verdikt. Move the tool to another folder.`,
        line: null,
      };
    }
    return header.problem;
  }
}
