import { basename } from "node:path";

import { Injectable } from "@nestjs/common";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SCREENS } from "@repo/core/modules/problem-report/domain/diagnostics/screens.catalog";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type HiddenKind,
  type HiddenValue,
  type KnownValue,
  scrub,
  type ScrubOptions,
} from "@repo/logging/scrub";

export interface Cleaner {
  readonly hidden: readonly HiddenValue[];
  readonly clean: (text: string) => string;
  readonly cleanGenerated: (text: string) => string;
}

export interface WordsCleaner {
  cleaner: Cleaner;
  complete: boolean;
}

interface Gathered {
  values: readonly KnownValue[];
  failures: readonly unknown[];
}

const PORT = /:\d+$/u;

type Read = <Value>(source: () => Promise<Value>) => Promise<Value[]>;

@Injectable()
export class CleanerService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly system: SystemService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
    private readonly worktrees: WorktreeService,
    private readonly sessions: SessionService,
    private readonly server: ServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "cleaner" });
  }

  public async open(): Promise<Cleaner> {
    const { values, failures } = await this.gather();
    if (failures.length > 0) {
      throw failures[0];
    }
    return cleanerOf(values);
  }

  public async openForWords(): Promise<WordsCleaner> {
    const { values, failures } = await this.gather();
    return { cleaner: cleanerOf(values), complete: failures.length === 0 };
  }

  private async gather(): Promise<Gathered> {
    const failures: unknown[] = [];
    const read: Read = async (source) => {
      try {
        return [await source()];
      } catch (error) {
        this.logger.warn("a source of the values to hide could not be read", {
          err: error,
        });
        failures.push(error);
        return [];
      }
    };
    const gathered = await Promise.all([
      this.ofOwner(read),
      this.ofDevice(read),
      this.ofRepos(read),
      this.ofTasks(read),
      this.ofSessions(read),
      this.ofServers(read),
    ]);
    return { values: gathered.flat(), failures };
  }

  private async ofOwner(read: Read): Promise<KnownValue[]> {
    const owners = await read(() => this.system.owner());
    return owners.flatMap(({ home, user, deviceName }): KnownValue[] => {
      const [shortDeviceName = ""] = deviceName.split(".", 1);
      return [
        { kind: "home", value: home },
        { kind: "user", value: user },
        ...known("device", [deviceName, shortDeviceName]),
      ];
    });
  }

  private async ofDevice(read: Read): Promise<KnownValue[]> {
    const found = await read(() => this.server.namesOfDevice());
    return found.flatMap(({ account, device }) => [
      ...known("user", [account]),
      ...known("device", [device]),
    ]);
  }

  private async ofRepos(read: Read): Promise<KnownValue[]> {
    const [repos = []] = await read(() => this.repos.known());
    const values = await Promise.all(
      repos.map(async (repo) => {
        const [remotes = []] = await read(() => this.remotesOf(repo));
        return [
          ...known("repo", [repo.name, basename(repo.root)]),
          ...remotes.flatMap(ofRemote),
        ];
      }),
    );
    return values.flat();
  }

  private async remotesOf(repo: RepoView): Promise<string[]> {
    try {
      return await this.repos.remotesOf(repo);
    } catch (error) {
      this.logger.warn("the remotes of a repository could not be read", {
        err: error,
      });
      if (
        error instanceof ExceptionBase &&
        error.code === EXCEPTION_CODES.PROCESS_CWD_INVALID
      ) {
        return [];
      }
      throw error;
    }
  }

  private async ofTasks(read: Read): Promise<KnownValue[]> {
    const [tasks = []] = await read(() => this.tasks.summaries());
    const found = await read(() =>
      this.worktrees.forTasks(tasks.map(({ taskId }) => taskId)),
    );
    return [
      ...tasks.flatMap(
        ({ title, repoName, repoRemote, branch }): KnownValue[] => [
          { kind: "title", value: title },
          { kind: "repo", value: repoName },
          ...ofRemote(repoRemote),
          ...known("branch", [branch]),
        ],
      ),
      ...found
        .flatMap((worktrees) => [...worktrees.values()])
        .flatMap(({ path, branch }) =>
          known("branch", [branch, path === null ? null : basename(path)]),
        ),
    ];
  }

  private async ofSessions(read: Read): Promise<KnownValue[]> {
    const [sessions = []] = await read(() => this.sessions.wordings());
    return sessions.map(({ title }) => ({ kind: "title", value: title }));
  }

  private async ofServers(read: Read): Promise<KnownValue[]> {
    const [connections = []] = await read(() => this.server.connections());
    await read(() => this.assertSessionsRead());
    const values = await Promise.all(
      connections.map(async ({ orgId, session }) => [
        ...known("organisation", [
          session.organisation,
          session.host,
          session.host.replace(PORT, ""),
        ]),
        ...known("email", [session.email]),
        ...ofRemote(session.pluginRepository),
        ...(await read(() => this.membersOf(orgId))).flat(),
      ]),
    );
    return values.flat();
  }

  private async assertSessionsRead(): Promise<void> {
    if (await this.server.hasUnreadableSession()) {
      throw new Error("the sessions to hide could not be read");
    }
  }

  private async membersOf(orgId: string): Promise<KnownValue[]> {
    const names = await this.server.namesToHide(orgId);
    if (names.length === 0) {
      this.logger.error("the members to hide could not be told");
      throw new Error("the members to hide could not be told");
    }
    return known("member", names);
  }
}

function cleanerOf(values: readonly KnownValue[]): Cleaner {
  const hidden = new Map<string, HiddenValue>();
  const clean = (text: string, options: ScrubOptions): string => {
    const scrubbed = scrub(text, values, options);
    for (const value of scrubbed.hidden) {
      hidden.set(`${value.kind}:${value.value ?? ""}`, value);
    }
    return scrubbed.text;
  };
  return {
    get hidden() {
      return [...hidden.values()];
    },
    clean: (text) => clean(text, { text: "words" }),
    cleanGenerated: (text) => clean(text, { text: "generated", kept: SCREENS }),
  };
}

function known(
  kind: HiddenKind,
  values: readonly (string | null)[],
): KnownValue[] {
  return values.flatMap((value) => (value === null ? [] : [{ kind, value }]));
}

function ofRemote(remote: string | null): KnownValue[] {
  if (remote === null) {
    return [];
  }
  const [owner = "", repo = ""] = remote.split("/").slice(-2);
  return [
    ...known("remote", [remote, `${owner}/${repo}`, owner]),
    { kind: "repo", value: repo.replace(/\.git$/u, "") },
  ];
}
