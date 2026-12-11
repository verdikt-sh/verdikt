import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { IssueTrackerPort } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import { foundIssuesSchema } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.schema";
import {
  GhNotSignedInException,
  IssueSearchFailedException,
  ProblemReportNotSentException,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.exceptions";
import type {
  CreatedIssue,
  IssueCandidate,
  IssueSearch,
  NewIssue,
  SearchedPlace,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import type { ProcessService } from "@repo/core/modules/process/process.service";

const TIMEOUT_MS = 30_000;
const SIGNED_OUT = 1;
const AUTH_REQUIRED = 4;
const ISSUE_URL = /https:\/\/github\.com\/\S+\/issues\/(\d+)/u;

const REPOSITORY = ["-R", "github.com/verdikt-sh/verdikt"];
const STATUS = ["auth", "status", "--active", "--hostname", "github.com"];
const CREATE = ["issue", "create", ...REPOSITORY];
const LISTS: Readonly<Record<SearchedPlace, readonly string[]>> = {
  "open-issues": ["issue", "list", ...REPOSITORY, "--state=open"],
  "closed-issues": ["issue", "list", ...REPOSITORY, "--state=closed"],
  "open-pull-requests": ["pr", "list", ...REPOSITORY, "--state=open"],
};
const FOUND = ["--limit=5", "--json=number,title,url,body"];
const NOT_A_WORD = /[^\p{L}\p{N}-]+/gu;
const LEADING_DASHES = /(?<=^|\s)-+/gu;
const QUERY_LENGTH = 100;

export interface GhIssueTrackerOptions {
  processes: Pick<ProcessService, "openDialogue">;
  logger: Pick<LoggerPort, "warn">;
  timeoutMs?: number;
}

interface GhAnswer {
  code: number | null;
  output: string;
}

export class GhIssueTrackerAdapter implements IssueTrackerPort {
  public constructor(private readonly options: GhIssueTrackerOptions) {}

  public async signedIn(): Promise<boolean> {
    try {
      const { code } = await this.gh({ args: STATUS, input: "" });
      if (code !== 0 && code !== SIGNED_OUT) {
        this.options.logger.warn("gh did not say whether it is signed in", {
          code,
        });
      }
      return code === 0;
    } catch (error) {
      this.options.logger.warn("gh did not start", { err: error });
      return false;
    }
  }

  public async search({
    query,
    among,
  }: IssueSearch): Promise<readonly IssueCandidate[]> {
    const words = wordsOf(query);
    if (words === "") {
      return [];
    }
    const { code, output } = await this.gh({
      args: [...LISTS[among], `--search=${words}`, ...FOUND],
      input: "",
    }).catch((error: unknown) => {
      this.options.logger.warn("gh did not start", { err: error });
      throw new IssueSearchFailedException("gh did not start");
    });
    const found = code === 0 ? foundIssuesSchema.safeParse(json(output)) : null;
    if (found?.success !== true) {
      this.options.logger.warn("gh did not search the issues", { code });
      throw new IssueSearchFailedException("gh did not search the issues");
    }
    return found.data.map(({ number, title, url, body }) => ({
      number,
      title,
      url,
      body,
      among,
    }));
  }

  public async create({ title, body }: NewIssue): Promise<CreatedIssue> {
    const { code, output } = await this.gh({
      args: [...CREATE, `--title=${title}`, "--body-file", "-"],
      input: body,
    }).catch((error: unknown) => {
      this.options.logger.warn("gh did not start", { err: error });
      throw new ProblemReportNotSentException("gh did not start");
    });
    if (code === AUTH_REQUIRED) {
      throw new GhNotSignedInException("gh has no account on github.com");
    }
    const [url, number] = ISSUE_URL.exec(output) ?? [];
    if (code !== 0 || url === undefined) {
      this.options.logger.warn("gh did not create the issue", { code });
      throw new ProblemReportNotSentException("gh did not create the issue");
    }
    return { number: Number(number), url };
  }

  private async gh({
    args,
    input,
  }: {
    args: readonly string[];
    input: string;
  }): Promise<GhAnswer> {
    const decoder = new TextDecoder();
    let output = "";
    const dialogue = await this.options.processes.openDialogue({
      owner: { kind: "problem-report", id: "gh" },
      command: "gh",
      args: [...args],
      cwd: "/",
      env: { GH_PROMPT_DISABLED: "1" },
      timeoutMs: this.options.timeoutMs ?? TIMEOUT_MS,
      onOutput: ({ stream, bytes }) => {
        if (stream === "out") {
          output += decoder.decode(bytes, { stream: true });
        }
      },
    });
    dialogue.write(input);
    dialogue.end();
    const { code } = await dialogue.exited;
    return { code, output };
  }
}

function wordsOf(query: string): string {
  return query
    .replaceAll(NOT_A_WORD, " ")
    .replaceAll(LEADING_DASHES, "")
    .trim()
    .slice(0, QUERY_LENGTH);
}

function json(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}
