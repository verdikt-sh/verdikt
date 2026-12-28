import { Inject, Injectable } from "@nestjs/common";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  ISSUE_TRACKER_PORT,
  type IssueTrackerPort,
} from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import { COMPARING_INSTRUCTION } from "@repo/core/modules/problem-report/adapters/report-writing/report-writing.constants";
import {
  comparingRequestOf,
  duplicatesIn,
  writingRequestOf,
  writtenIn,
} from "@repo/core/modules/problem-report/adapters/report-writing/report-writing.mapper";
import {
  type DuplicateIssue,
  type IssueCandidate,
  type ProblemReportFields,
  type RenderedReport,
  type ReportAuthor,
  SEARCHED_PLACES,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import {
  authorOf,
  ProblemReportVO,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.vo";
import {
  type Cleaner,
  CleanerService,
} from "@repo/core/modules/problem-report/services/cleaner/cleaner.service";
import { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/session.service";
import type { HiddenValue } from "@repo/logging/scrub";

export interface WrittenReport {
  kind: "written";
  draft: RenderedReport;
  duplicates: DuplicateIssue[];
  searched: boolean;
  hidden: HiddenValue[];
}

export type ReportWriting = WrittenReport | { kind: "unavailable" };

const WRITING_TIMEOUT_MS = 90_000;
const COMPARING_TIMEOUT_MS = 60_000;
const ANSWER_LIMIT_BYTES = 64 * 1024;
const REPORT_LANGUAGE = "English";
const UNAVAILABLE: ReportWriting = { kind: "unavailable" };

interface Question {
  system: string;
  prompt: string;
  timeoutMs: number;
}

@Injectable()
export class WriteReportService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly agents: AgentProviderService,
    private readonly accounts: AgentAccountService,
    private readonly cleaners: CleanerService,
    @Inject(ISSUE_TRACKER_PORT) private readonly tracker: IssueTrackerPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "write-report" });
  }

  public async write(
    draft: ProblemReportFields,
    signal: AbortSignal | null,
  ): Promise<ReportWriting> {
    const cleaner = await this.cleaner();
    if (cleaner === null) {
      return this.unavailable("cleaning", signal);
    }
    const { clean, cleanGenerated } = cleaner;
    const words = clean(textOf(draft, "user"));
    const printed = await this.ask(
      {
        system: REPORT_ISSUE_SKILL,
        prompt: writingRequestOf({
          words,
          diagnostics: cleanGenerated(textOf(draft, "verdikt")),
        }),
        timeoutMs: WRITING_TIMEOUT_MS,
      },
      signal,
    );
    const answer = printed === null ? null : writtenIn(printed);
    if (answer === null) {
      return this.unavailable("writing", signal);
    }
    const { queries, type, ...texts } = answer;
    const writer =
      (await this.agents.printer())?.description.shortLabel ?? null;
    const written = new ProblemReportVO(draft).written({
      title: clean(texts.title),
      type,
      steps: clean(texts.steps),
      expected: clean(texts.expected),
      lead: clean(texts.lead),
      writer,
    });
    const candidates = await this.candidatesOf(queries.map(clean), signal);
    const numbers =
      candidates === null || candidates.length === 0
        ? []
        : await this.sameAs(words, { candidates, signal });
    if (numbers === null) {
      return this.unavailable("comparing", signal);
    }
    const duplicates = numbers.flatMap((number) =>
      (candidates ?? [])
        .filter((candidate) => candidate.number === number)
        .map(({ body: _body, ...duplicate }) => duplicate),
    );
    return {
      kind: "written",
      draft: written.withDuplicates(duplicates.map(({ number }) => number))
        .rendered,
      duplicates,
      searched: candidates !== null,
      hidden: [...cleaner.hidden],
    };
  }

  public async agent(): Promise<string | null> {
    const printer = await this.agents.printer();
    return printer?.description.id ?? null;
  }

  private async cleaner(): Promise<Cleaner | null> {
    try {
      return await this.cleaners.open();
    } catch {
      return null;
    }
  }

  private async candidatesOf(
    queries: readonly string[],
    signal: AbortSignal | null,
  ): Promise<readonly IssueCandidate[] | null> {
    if (signal?.aborted === true || !(await this.tracker.signedIn())) {
      return null;
    }
    try {
      const found = await Promise.all(
        SEARCHED_PLACES.map((among, place) =>
          this.tracker.search({ query: queries[place] ?? "", among }),
        ),
      );
      return found.flat();
    } catch (error) {
      this.logger.warn("the duplicates of a report could not be searched", {
        err: error,
      });
      return null;
    }
  }

  private async sameAs(
    words: string,
    {
      candidates,
      signal,
    }: {
      candidates: readonly IssueCandidate[];
      signal: AbortSignal | null;
    },
  ): Promise<readonly number[] | null> {
    const printed = await this.ask(
      {
        system: COMPARING_INSTRUCTION,
        prompt: comparingRequestOf(words, candidates),
        timeoutMs: COMPARING_TIMEOUT_MS,
      },
      signal,
    );
    const numbers = printed === null ? null : duplicatesIn(printed);
    return numbers === null ? null : [...new Set(numbers)];
  }

  private async ask(
    { system, prompt, timeoutMs }: Question,
    signal: AbortSignal | null,
  ): Promise<string | null> {
    const printer = await this.agents.printer();
    if (printer === null) {
      return null;
    }
    const env = printer.description.accounts
      ? await this.accounts.environmentShown(printer.description.id)
      : {};
    if (env === null) {
      return null;
    }
    return printer.print.answer({
      size: "medium",
      system,
      prompt,
      answerLanguage: REPORT_LANGUAGE,
      timeoutMs,
      queue: "report",
      env,
      maxBytes: ANSWER_LIMIT_BYTES,
      isolated: true,
      signal,
    });
  }

  private unavailable(step: string, signal: AbortSignal | null): ReportWriting {
    if (signal?.aborted !== true) {
      this.logger.warn("the agent did not write a report", { step });
    }
    return UNAVAILABLE;
  }
}

function textOf(
  { sections }: ProblemReportFields,
  author: ReportAuthor,
): string {
  return sections
    .filter((section) => authorOf(section) === author)
    .map(({ text }) => text)
    .join("\n\n");
}
