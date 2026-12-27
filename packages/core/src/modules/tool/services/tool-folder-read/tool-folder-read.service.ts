import { posix } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventLoopPace } from "@repo/core/libs/async/event-loop-pace";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { LruMap } from "@repo/core/libs/cache/lru-map";
import { comparePaths } from "@repo/core/libs/paths/path-order";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
  type ToolFileAsk,
  type ToolFileEntry,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import type {
  ToolFileContent,
  ToolHeader,
  ToolHelper,
  ToolRunner,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface ReadTool {
  name: string;
  path: string;
  files: string[];
  content: string;
  modifiedAt: Date;
  runner: ToolRunner;
  header: ToolHeader;
  problem: { reason: string; line: number | null } | null;
  helpers: ToolHelper[];
  fingerprint: string;
}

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
  content: string;
  version: string;
  modifiedAt: Date;
  read: ReadScript;
}

interface SharedHelpers {
  used: ToolHelper[];
  key: string;
  textOf: (script: string) => string;
}

const KEPT_FOLDERS = 32;
const LONGEST_WORK_MS = 8;
const OUTSIDE: ToolFileContent = { kind: "hidden", why: "link", sha256: null };

function isUnreadable(read: ToolFileContent | null): boolean {
  return read?.kind === "hidden" && read.why === "unreadable";
}

@Injectable()
export class ToolFolderReadService {
  private readonly kept = new LruMap<KeptFolder>(KEPT_FOLDERS);
  private readonly turns = new KeyedQueue();
  private readonly pace = new EventLoopPace(LONGEST_WORK_MS);

  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly names: ToolNameDomainService,
    private readonly headers: ToolHeaderDomainService,
    private readonly languages: ToolLanguageDomainService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly trust: TrustService,
  ) {}

  public keeps(path: string): boolean {
    return this.names.kindOf(path) !== "ignored";
  }

  public read(folder: string): Promise<readonly ReadTool[]> {
    return this.turns.run(folder, () => this.readInTurn(folder));
  }

  private async readInTurn(folder: string): Promise<readonly ReadTool[]> {
    const before = this.kept.get(folder);
    const entries = await this.disk.scan({
      folder,
      keep: (path) => this.keeps(path),
    });
    if (before !== null && this.isSame(before, entries)) {
      return before.tools;
    }
    const files = await this.filesOf(folder, { entries, before });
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
    folder: string,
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
      } else if (isOutside || kind === "ignored") {
        const read = kind === "helper" ? OUTSIDE : null;
        files.set(path, { version, read, script: null });
      } else {
        files.set(path, { version, read: null, script: null });
        asked.push({ path, as: kind });
      }
    }
    if (asked.length > 0) {
      const read = await this.disk.read({ folder, files: asked });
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
    if (as === "helper") {
      return { version, read, script: null };
    }
    if (read?.kind !== "text") {
      return { version, read: null, script: null };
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
    for (const { path, version, modifiedAt } of entries) {
      const { read = null, script = null } = files.get(path) ?? {};
      if (script !== null && read?.kind === "text") {
        const { content } = read;
        scripts.push({ path, content, version, modifiedAt, read: script });
      } else if (read !== null) {
        helpers.push({ path, read });
      }
    }
    const shared = this.names.sharedNames(scripts.map(({ path }) => path));
    const byFolder = this.approvals.byFolder(helpers);
    const byScriptFolder = new Map<string, SharedHelpers>();
    const fingerprints = new Map<string, KeptFingerprint>();
    const tools: ReadTool[] = [];
    for (const script of scripts.toSorted((a, b) =>
      comparePaths(a.path, b.path),
    )) {
      const { path, content, modifiedAt, read } = script;
      const name = this.names.nameOf(path);
      const same = shared.get(name) ?? [path];
      if (same[0] !== path) {
        continue;
      }
      const folder = posix.dirname(path);
      const beside =
        byScriptFolder.get(folder) ??
        this.sharedOf(this.approvals.helpersOf(path, byFolder), files);
      byScriptFolder.set(folder, beside);
      const print = this.fingerprintOf(script, { beside, before });
      fingerprints.set(path, print);
      tools.push({
        name,
        path,
        files: same,
        content,
        modifiedAt,
        runner: read.runner,
        header: read.header,
        problem: this.problemOf(name, { files: same, header: read.header }),
        helpers: beside.used,
        fingerprint: print.fingerprint,
      });
      await this.pace.breathe();
    }
    return { tools, fingerprints };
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
    { beside, before }: { beside: SharedHelpers; before: KeptFolder | null },
  ): KeptFingerprint {
    const key = JSON.stringify([version, beside.key]);
    const known = before?.fingerprints.get(path) ?? null;
    return known?.key === key
      ? known
      : {
          key,
          fingerprint: this.trust.fingerprintOf(beside.textOf(content)),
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
