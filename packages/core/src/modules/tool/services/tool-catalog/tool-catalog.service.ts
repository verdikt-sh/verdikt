import { join } from "node:path";

import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import { shownPath } from "@repo/core/libs/paths/shown-path";
import {
  FileWatcherService,
  type FolderFollower,
  type FollowedFolder,
} from "@repo/core/modules/file-watcher/file-watcher.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoDisconnectedEvent } from "@repo/core/modules/repo/domain/repo/repo-disconnected.event";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import {
  ToolInLinkedFolderException,
  ToolNotDeletedException,
  ToolNotFoundException,
} from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ToolPageResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import type {
  ListToolGroupsResponseDto,
  ToolResponseDto,
} from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import {
  type ReadTool,
  ToolFolderReadService,
} from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import {
  type TrustState,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

const TOOLS_FOLDER = ".verdikt/tools";

export interface ToolRef {
  repoId: string | null;
  name: string;
}

export interface ToolFileRef extends ToolRef {
  file: string;
}

export interface ToolPlaceRef extends ToolRef {
  worktree: string | null;
}

export interface PlacedTool {
  tool: ReadTool;
  root: string;
  repoRoot: string | null;
  path: string;
  runsIn: string;
}

export interface WatchToolsOptions {
  signal?: AbortSignal | undefined;
}

interface Shelf {
  repo: RepoView | null;
  root: string;
  folder: string;
  shown: string;
}

interface ProjectShelf extends Shelf {
  repo: RepoView;
}

interface Stocked<S extends Shelf = Shelf> {
  shelf: S;
  tools: readonly ReadTool[];
}

interface Stock {
  projects: Stocked<ProjectShelf>[];
  personal: Stocked;
}

interface Found {
  shelf: Shelf;
  tool: ReadTool;
}

type Beside = Pick<ToolResponseDto, "hidesPersonal" | "hiddenIn">;

@Injectable()
@EventsHandler(RepoAddedEvent, RepoDisconnectedEvent)
export class ToolCatalogService
  implements
    IEventHandler<RepoAddedEvent | RepoDisconnectedEvent>,
    OnModuleDestroy
{
  private readonly changes = new VersionedStream<null>({ same: () => false });
  private readonly follower: FolderFollower;
  private readers = 0;

  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly folders: ToolFolderReadService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly repos: RepoService,
    private readonly trust: TrustService,
    files: FileWatcherService,
    logging: LoggingService,
  ) {
    this.follower = files.follower({
      onChanged: () => {
        this.changed();
      },
      tellsOpened: true,
      logger: logging.child({ context: "tool" }),
    });
  }

  public handle(): void {
    this.changed();
  }

  public onModuleDestroy(): Promise<void> {
    return this.follower.stop();
  }

  public async groups(): Promise<ListToolGroupsResponseDto> {
    const { projects, personal } = await this.stockOf(
      await this.repos.connected(),
    );
    const hidden = this.reposByName(projects);
    const mine = new Set(personal.tools.map(({ name }) => name));
    const [groups, shown] = await Promise.all([
      Promise.all(
        projects.map(async (stocked) => ({
          repoId: stocked.shelf.repo.id,
          repoName: stocked.shelf.repo.name,
          tools: await this.listed(stocked, (name) => ({
            hidesPersonal: mine.has(name),
            hiddenIn: [],
          })),
        })),
      ),
      this.listed(personal, (name) => ({
        hidesPersonal: false,
        hiddenIn: hidden.get(name) ?? [],
      })),
    ]);
    return { groups, personal: shown };
  }

  public async get({
    repoId,
    name,
  }: ToolRef): Promise<ToolPageResponseDto | null> {
    const repo = repoId === null ? null : await this.repos.get(repoId);
    const { projects, personal } = await this.stockOf(
      repo === null ? [] : [repo],
    );
    const [project = null] = projects.flatMap(({ shelf, tools }) =>
      this.named(tools, name).map((tool) => ({ shelf, tool })),
    );
    const [mine = null] = this.named(personal.tools, name);
    if (project !== null) {
      const place = { hidesPersonal: mine !== null, hiddenIn: [] };
      return this.detailOf(project, { place, runsIn: project.shelf.root });
    }
    if (mine === null) {
      return null;
    }
    const others = await this.stockOf(await this.repos.connected());
    return this.detailOf(
      { shelf: personal.shelf, tool: mine },
      {
        place: {
          hidesPersonal: false,
          hiddenIn: this.reposByName(others.projects).get(name) ?? [],
        },
        runsIn: personal.shelf.root,
      },
    );
  }

  public async every(): Promise<ReadTool[]> {
    const { projects, personal } = await this.stockOf(
      await this.repos.connected(),
    );
    return [...projects, personal].flatMap(({ tools }) => tools);
  }

  public async toRun({
    repoId,
    name,
    worktree,
  }: ToolPlaceRef): Promise<PlacedTool | null> {
    const repo = repoId === null ? null : await this.repos.get(repoId);
    const shelves: Shelf[] = [
      ...this.projectShelvesOf(repo === null ? [] : [repo]).map((shelf) => ({
        ...shelf,
        folder: join(worktree ?? shelf.root, TOOLS_FOLDER),
      })),
      this.personalShelf(),
    ];
    for (const shelf of shelves) {
      const [tool = null] = this.named(
        await this.folders.read(shelf.folder),
        name,
      );
      if (tool !== null) {
        return {
          tool,
          root: shelf.root,
          repoRoot: repo?.root ?? null,
          path: join(shelf.folder, tool.path),
          runsIn: worktree ?? shelf.root,
        };
      }
    }
    return null;
  }

  public async rootOf({
    repoId,
    level,
  }: {
    repoId: string | null;
    level: ToolLevel;
  }): Promise<string> {
    return level === "personal" || repoId === null
      ? this.disk.home()
      : (await this.repos.get(repoId)).root;
  }

  public async repoIdsByRoot(): Promise<Map<string, string | null>> {
    const connected = await this.repos.connected();
    return new Map<string, string | null>([
      ...connected.map(({ root, id }) => [root, id] as const),
      [this.disk.home(), null],
    ]);
  }

  public levelOf(root: string): ToolLevel {
    return root === this.disk.home() ? "personal" : "project";
  }

  public async pathOf(ref: ToolFileRef): Promise<string> {
    const { shelf, path } = await this.placeOf(ref);
    return join(shelf.folder, path);
  }

  public async remove(ref: ToolFileRef): Promise<void> {
    const { shelf, path } = await this.placeOf(ref);
    const removal = await this.disk.remove({ folder: shelf.folder, path });
    if (removal === "linked") {
      throw new ToolInLinkedFolderException(
        "the folder of a tool is a link to another one",
        { metadata: { file: ref.file } },
      );
    }
    if (removal === "failed") {
      throw new ToolNotDeletedException("the file of a tool is still there", {
        metadata: { file: ref.file },
      });
    }
    this.changed();
  }

  public async *watch({
    signal,
  }: WatchToolsOptions): AsyncGenerator<Record<string, never>> {
    this.readers += 1;
    try {
      void this.followFolders();
      const changes = this.changes.changes({
        after: this.changes.latest?.next ?? 0,
        signal,
      });
      while ((await changes.next()).done !== true) {
        yield {};
      }
    } finally {
      this.readers -= 1;
      void this.followFolders();
    }
  }

  public changed(): void {
    void this.followFolders();
    this.changes.publish(null);
  }

  private followFolders(): Promise<void> {
    return this.follower.follow(async () => {
      if (this.readers === 0) {
        return [];
      }
      const shelves = [
        ...this.projectShelvesOf(await this.repos.connected()),
        this.personalShelf(),
      ];
      return shelves.map(({ folder }): FollowedFolder => ({
        key: folder,
        folder,
        depth: Number.POSITIVE_INFINITY,
        keep: (name) => this.folders.keeps(name),
      }));
    });
  }

  private projectShelvesOf(repos: readonly RepoView[]): ProjectShelf[] {
    const home = this.disk.home();
    return repos
      .filter(({ root }) => root !== home)
      .toSorted((a, b) => a.name.localeCompare(b.name, "en"))
      .map((repo) => ({
        repo,
        root: repo.root,
        folder: join(repo.root, TOOLS_FOLDER),
        shown: TOOLS_FOLDER,
      }));
  }

  private personalShelf(): Shelf {
    const root = this.disk.home();
    return {
      repo: null,
      root,
      folder: join(root, TOOLS_FOLDER),
      shown: `~/${TOOLS_FOLDER}`,
    };
  }

  private async stockOf(repos: readonly RepoView[]): Promise<Stock> {
    const [projects, personal] = await Promise.all([
      Promise.all(
        this.projectShelvesOf(repos).map((shelf) => this.stocked(shelf)),
      ),
      this.stocked(this.personalShelf()),
    ]);
    return { projects, personal };
  }

  private async stocked<S extends Shelf>(shelf: S): Promise<Stocked<S>> {
    return { shelf, tools: await this.folders.read(shelf.folder) };
  }

  private reposByName(
    projects: readonly Stocked<ProjectShelf>[],
  ): Map<string, string[]> {
    const repos = new Map<string, string[]>();
    for (const { shelf, tools } of projects) {
      for (const { name } of tools) {
        const known = repos.get(name);
        if (known === undefined) {
          repos.set(name, [shelf.repo.name]);
        } else {
          known.push(shelf.repo.name);
        }
      }
    }
    return repos;
  }

  private named(tools: readonly ReadTool[], name: string): ReadTool[] {
    return tools.filter((tool) => tool.name === name);
  }

  private async listed(
    { shelf, tools }: Stocked,
    besideOf: (name: string) => Beside,
  ): Promise<ToolResponseDto[]> {
    const states = await this.statesOf({ shelf, tools });
    return tools.map((tool) =>
      this.shownOf(
        { shelf, tool },
        {
          ...besideOf(tool.name),
          trust: states.get(this.approvals.scriptOf(tool.name)) ?? "new",
        },
      ),
    );
  }

  private async detailOf(
    { shelf, tool }: Found,
    { place, runsIn }: { place: Beside; runsIn: string },
  ): Promise<ToolPageResponseDto> {
    const content = this.approvals.textOf(tool, tool.helpers);
    const { question } = await this.trust.check({
      root: shelf.root,
      script: this.approvals.scriptOf(tool.name),
      content,
    });
    const change =
      question?.kind === "changed" && shelf.repo !== null
        ? await this.repos.lastChangeOf({
            root: shelf.root,
            path: `${TOOLS_FOLDER}/${tool.path}`,
          })
        : null;
    const isChanged = question?.kind === "changed";
    return {
      ...this.shownOf(
        { shelf, tool },
        {
          ...place,
          trust: question === null ? "trusted" : isChanged ? "changed" : "new",
        },
      ),
      source: tool.content,
      approval: {
        fingerprint: tool.fingerprint,
        content,
        ...this.approvals.reachOf(tool),
        diff: this.approvals.closed(question?.diff ?? null),
      },
      changedBy: change?.author ?? null,
      changedAt: change?.at ?? tool.modifiedAt,
      runsIn: shownPath({ path: runsIn, home: this.disk.home() }),
    };
  }

  private async placeOf({
    repoId,
    name,
    file,
  }: ToolFileRef): Promise<{ shelf: Shelf; path: string }> {
    const { projects, personal } = await this.stockOf(
      repoId === null ? [] : [await this.repos.get(repoId)],
    );
    for (const { shelf, tools } of [...projects, personal]) {
      const path = this.named(tools, name)
        .flatMap(({ files }) => files)
        .find((candidate) => this.fileOf(shelf, candidate) === file);
      if (path !== undefined) {
        return { shelf, path };
      }
    }
    throw new ToolNotFoundException("no tool has this file", {
      metadata: { name, file },
    });
  }

  private statesOf({
    shelf,
    tools,
  }: Stocked): Promise<Map<string, TrustState>> {
    return this.trust.statesOf({
      root: shelf.root,
      scripts: tools.map(({ name, fingerprint }) => ({
        script: this.approvals.scriptOf(name),
        fingerprint,
      })),
    });
  }

  private fileOf({ shown }: Shelf, path: string): string {
    return `${shown}/${path}`;
  }

  private shownOf(
    { shelf, tool }: Found,
    place: Pick<ToolResponseDto, "trust" | "hidesPersonal" | "hiddenIn">,
  ): ToolResponseDto {
    const { header, problem } = tool;
    return {
      name: tool.name,
      level: shelf.repo === null ? "personal" : "project",
      repoName: shelf.repo?.name ?? null,
      file: this.fileOf(shelf, tool.path),
      script: tool.path,
      language: tool.runner.language,
      runsWith: tool.runner.runsWith,
      description: header.description,
      inputs: header.inputs,
      outputs: header.outputs,
      secrets: header.secrets,
      confirm: header.confirm,
      timeoutMs: header.timeoutMs,
      helpers: this.approvals.ownFilesIn(tool.helpers),
      problem:
        problem === null
          ? null
          : {
              ...problem,
              files: tool.files.map((path) => this.fileOf(shelf, path)),
            },
      ...place,
    };
  }
}
