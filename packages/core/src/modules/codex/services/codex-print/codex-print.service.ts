import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type {
  AgentPrint,
  AgentPrintRequest,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  CODEX_CLI_PORT,
  type CodexCliPort,
  type CodexListedModel,
  type CodexPrinted,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { CODEX_PRICES } from "@repo/core/modules/codex/domain/codex-price/codex-price.catalog";
import { CodexInstallationService } from "@repo/core/modules/codex/services/codex-installation/codex-installation.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const STANDARD = "standard";

function cheapestOf(listed: readonly CodexListedModel[]): string | null {
  const names = new Set(listed.map(({ slug }) => slug));
  const [cheapest] = CODEX_PRICES.models
    .filter(({ model, speed }) => speed === STANDARD && names.has(model))
    .toSorted((one, other) => one.perMillion.output - other.perMillion.output);
  return cheapest?.model ?? null;
}

function textOf(printed: CodexPrinted): string | null {
  return printed.kind === "answered" ? printed.text : null;
}

@Injectable()
export class CodexPrintService implements AgentPrint {
  public readonly writesTitles = true;

  private readonly queue = new KeyedQueue();
  private readonly refused = new Set<string>();

  public constructor(
    @Inject(CODEX_CLI_PORT) private readonly cli: CodexCliPort,
    private readonly installation: CodexInstallationService,
    private readonly logger: LoggingService,
  ) {}

  public answer(request: AgentPrintRequest): Promise<string | null> {
    return this.queue.run(request.queue, () => this.answered(request));
  }

  private async answered({
    size,
    system,
    answerLanguage,
    prompt,
    timeoutMs,
    maxBytes,
    env,
    signal,
  }: AgentPrintRequest): Promise<string | null> {
    const path = await this.installation.locate();
    const own = path === null ? null : await this.installation.settingsOf(path);
    if (path === null || own === null) {
      return null;
    }
    if (own.ownServer) {
      this.logger.info("Codex prints nothing for a user with their own server");
      return null;
    }
    const print = (model: string | null): Promise<CodexPrinted> =>
      this.cli.printed(path, {
        model,
        system: `${system}\n\nAnswer in ${answerLanguage}.`,
        prompt,
        credentialStore: own.credentialStore,
        timeoutMs,
        maxBytes,
        env,
        signal,
      });
    const small = size === "small" ? await this.smallModel(path) : null;
    const first = await print(small);
    if (small === null || first.kind !== "refused") {
      return textOf(first);
    }
    const second = textOf(await print(null));
    if (second !== null) {
      this.refused.add(small);
    }
    return second;
  }

  private async smallModel(path: string): Promise<string | null> {
    const cheapest = cheapestOf((await this.installation.modelsOf(path)) ?? []);
    return cheapest === null || this.refused.has(cheapest) ? null : cheapest;
  }
}
