import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentEffort,
  AgentProviderPort,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  CLAUDE_CODE_PORT,
  ClaudeCodeMissingException,
  ClaudeModelNotListedException,
  type ClaudeCodePort,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  AcceptedOptions,
  ClaudeChoice,
  ClaudeCodeInstallation,
  ClaudeEffort,
  ClaudeVersionedHookEvent,
  MergedModels,
  OwnSettings,
  PrintRequest,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  CLAUDE_EFFORTS,
  CLAUDE_HOOK_EVENT_SINCE,
  CLAUDE_VERSIONED_HOOK_EVENTS,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-models.constants";
import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";
import { ClaudeAgentService } from "@repo/core/modules/claude-code/services/claude-agent/claude-agent.service";
import { ModelListService } from "@repo/core/modules/claude-code/services/model-list/model-list.service";
import { ModelReadingService } from "@repo/core/modules/claude-code/services/model-reading/model-reading.service";
import { PrintService } from "@repo/core/modules/claude-code/services/print/print.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export {
  OUTSIDE_SIGN_INS,
  signInSettingsOf,
} from "@repo/core/modules/claude-code/domain/outside-sign-in/outside-sign-in.catalog";
export type {
  AcceptedOptions,
  ClaudeChoice,
  ClaudeCodeInstallation,
  ClaudeEffort,
  ClaudeModel,
  ClaudeVersionedHookEvent,
  MergedModels,
  PrintRequest,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";

export {
  CLAUDE_HAIKU,
  CLAUDE_SONNET,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-models.constants";

export interface ModelsOptions {
  fresh: boolean;
}

const FIND_TIMEOUT_MS = 2000;

const PLAIN_THEMES: ReadonlySet<string> = new Set(["dark", "light"]);

const THEME_OF_THE_TERMINAL = "auto";

const VERSION = /^\d+\.\d+\.\d+\S*/u;

const TIMED_OUT = Symbol("TIMED_OUT");

type Deadline = Promise<typeof TIMED_OUT>;

function versionIn(printed: string | null): string | null {
  return printed?.trim().match(VERSION)?.[0] ?? null;
}

interface EffortAsked {
  wanted: AgentEffort;
  levels: readonly ClaudeEffort[];
  version: string | null;
  listed: boolean;
}

interface ReadVersion {
  stamp: string;
  version: string;
}

@Injectable()
export class ClaudeCodeService {
  private readonly versions = new Map<string, ReadVersion>();

  public constructor(
    @Inject(CLAUDE_CODE_PORT) private readonly port: ClaudeCodePort,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly modelList: ModelListService,
    private readonly reading: ModelReadingService,
    private readonly prints: PrintService,
    private readonly agents: ClaudeAgentService,
  ) {}

  public agent(): AgentProviderPort {
    return this.agents.agentOf(this);
  }

  public async find(): Promise<ClaudeCodeInstallation | null> {
    const startedAt = performance.now();
    const caller = new AbortController();
    const deadline = Promise.withResolvers<typeof TIMED_OUT>();
    const timer = setTimeout(() => {
      caller.abort();
      deadline.resolve(TIMED_OUT);
    }, FIND_TIMEOUT_MS);
    timer.unref();
    try {
      const path = await this.locate(deadline.promise);
      if (path === null) {
        return null;
      }
      const stamp = await Promise.race([
        this.port.stamp(path),
        deadline.promise,
      ]);
      const read = this.versions.get(path);
      if (read?.stamp === stamp) {
        return { path, version: read.version };
      }
      const printed = await Promise.race([
        this.port.printedVersion(path, {
          signal: caller.signal,
          timeoutMs: Math.max(
            0,
            FIND_TIMEOUT_MS - (performance.now() - startedAt),
          ),
        }),
        deadline.promise,
      ]);
      const version = printed === TIMED_OUT ? null : versionIn(printed);
      if (version !== null && typeof stamp === "string") {
        this.versions.set(path, { stamp, version });
      }
      return { path, version };
    } finally {
      clearTimeout(timer);
      caller.abort();
    }
  }

  public async models({ fresh }: ModelsOptions): Promise<MergedModels> {
    if (!fresh) {
      return this.modelList.merged(await this.reading.last());
    }
    const installation = await this.find();
    const version = installation?.version ?? null;
    if (installation === null || version === null) {
      return this.modelList.merged(await this.reading.last());
    }
    return this.modelList.merged(
      await this.reading.read({ path: installation.path, version }),
    );
  }

  public async required(): Promise<ClaudeCodeInstallation> {
    const installation = await this.find();
    if (installation === null) {
      throw new ClaudeCodeMissingException("no claude on the PATH", {
        metadata: { agent: CLAUDE_AGENT.label },
      });
    }
    return installation;
  }

  public async accepted(choice: ClaudeChoice): Promise<AcceptedOptions> {
    const installation = await this.required();
    const last = await this.reading.last();
    const merged = this.modelList.merged(last);
    if (!this.modelList.isOffered(choice.model, merged)) {
      throw new ClaudeModelNotListedException(
        "the last list Claude Code gave does not hold this model",
        { metadata: { agent: CLAUDE_AGENT.label, model: choice.model } },
      );
    }
    const row = this.modelList.rowOf(choice.model, merged);
    return {
      command: installation.path,
      version: installation.version,
      effort: this.acceptedEffort({
        wanted: choice.effort,
        levels: row?.effortLevels ?? CLAUDE_EFFORTS,
        version: installation.version,
        listed: merged.complete,
      }),
      fastMode: choice.fastMode && row?.supportsFastMode === true,
      theme: this.acceptedTheme(last?.listing.own ?? null),
      hookEvents: this.acceptedHookEvents(installation.version),
    };
  }

  public async print(request: PrintRequest): Promise<string | null> {
    const installation = await this.find();
    if (installation === null) {
      return null;
    }
    return this.prints.run(installation, request);
  }

  private acceptedHookEvents(
    version: string | null,
  ): ClaudeVersionedHookEvent[] {
    if (version === null) {
      return [];
    }
    return CLAUDE_VERSIONED_HOOK_EVENTS.filter((event) =>
      this.modelList.reachesVersion(version, CLAUDE_HOOK_EVENT_SINCE[event]),
    );
  }

  private acceptedTheme(own: OwnSettings | null): string | null {
    return own !== null && (own.theme === null || PLAIN_THEMES.has(own.theme))
      ? THEME_OF_THE_TERMINAL
      : null;
  }

  private acceptedEffort({
    wanted,
    levels,
    version,
    listed,
  }: EffortAsked): ClaudeEffort | null {
    return this.modelList.effortUsed(
      wanted,
      listed || version === null
        ? levels
        : levels.filter((level) => this.modelList.reaches(version, level)),
    );
  }

  private async locate(deadline: Deadline): Promise<string | null> {
    const first = await Promise.race([this.search(), deadline]);
    if (first === TIMED_OUT) {
      return null;
    }
    if (first !== null || this.shellEnvironment.state().status !== "reading") {
      return first;
    }
    const read = await Promise.race([
      this.shellEnvironment.whenUsable(),
      deadline,
    ]);
    if (read === TIMED_OUT) {
      return null;
    }
    const second = await Promise.race([this.search(), deadline]);
    return second === TIMED_OUT ? null : second;
  }

  private search(): Promise<string | null> {
    const searchPath = this.shellEnvironment.agentEnvironment({}).PATH ?? null;
    return searchPath === null
      ? Promise.resolve(null)
      : this.port.locate(searchPath);
  }
}
