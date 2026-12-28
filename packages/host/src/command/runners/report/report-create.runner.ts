import {
  type CommandPlan,
  type CommandRunner,
  type InputAt,
  isAnswerOf,
  type OutputAt,
  planned,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";

type Report = InputAt<"problemReport.create">;

interface WrittenReport {
  readonly report: Report;
  readonly draft: Pick<
    OutputAt<"problemReport.draft">,
    "title" | "type" | "sections" | "hidden"
  >;
}

interface ReportGiven {
  readonly words: string;
  readonly title: string | null;
  readonly isFeature: boolean;
  readonly withDiagnostics: boolean;
  readonly sessionId: string | null;
  readonly rewritten: boolean;
}

function reportText({ report, draft }: WrittenReport): string {
  return [
    `Title: ${report.title}`,
    `Kind: ${report.type}`,
    ...draft.sections.map(
      ({ headings, text }) => `## ${headings[report.type]}\n${text}`,
    ),
    ...(draft.hidden.length === 0
      ? []
      : [
          `Hidden from it: ${[...new Set(draft.hidden.map(({ kind }) => kind))].join(", ")}.`,
        ]),
  ].join("\n\n");
}

export class ReportCreateRunner implements CommandRunner<"report create"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"report create">): Promise<CommandPlan> {
    const { problemReport, preference } = at.host;
    if (words.words.trim() === "" || options.title?.trim() === "") {
      throw mistyped(
        "A report needs words, and its title too when you give one.",
        "verdikt help report create",
      );
    }
    if (shared.session !== null && !options.diagnostics) {
      throw mistyped(
        "--session says whose diagnostics to attach: add --diagnostics.",
        "verdikt help report create",
      );
    }
    const { reportWriter, reportPostsWithGh } = await preference.get();
    const inBrowser = options.browser || !reportPostsWithGh;
    if (!inBrowser && !(await problemReport.tracker()).signedIn) {
      throw new CommandRefusal({
        code: "COMMAND.NO_TRACKER",
        message:
          "Verdikt publishes with the gh command, which is not signed in here. Add --browser to get the filled form instead.",
        help: "verdikt help report create",
      });
    }
    const written = await this.written(at, {
      words: words.words,
      title: options.title,
      isFeature: options.feature,
      withDiagnostics: options.diagnostics,
      sessionId:
        shared.session === null
          ? at.own.sessionId
          : (await at.names.find("session", shared.session)).id,
      rewritten:
        at.actor.kind === "person" &&
        !options["as-is"] &&
        !shared.yes &&
        reportWriter === "agent",
    });
    const { report } = written;
    if (inBrowser) {
      const link = await problemReport.browserUrl(report);
      return show(
        link,
        [
          ...(options.browser
            ? []
            : [
                "Your preferences publish a report in the browser, not with gh.",
              ]),
          `Open this address to publish it yourself:\n${link.url}`,
          ...(link.overflow === null
            ? []
            : [
                `Paste this in the form, under "${link.pasteUnder ?? "the last heading"}":\n${link.overflow}`,
              ]),
        ].join("\n\n"),
      );
    }
    if (at.actor.kind === "person") {
      at.say(`${reportText(written)}\n`);
    }
    return {
      kind: "do",
      calls: [
        planned("problemReport.create", {
          input: report,
          about: { title: report.title },
        }),
      ],
      after: (answers) => {
        const [issue] = answers.flatMap((answer) =>
          isAnswerOf("problemReport.create", answer) ? [answer.output] : [],
        );
        return Promise.resolve(
          issue === undefined
            ? null
            : { data: issue, text: `Published: ${issue.url}` },
        );
      },
    };
  }

  private async written(
    at: RunnerPlace,
    {
      words,
      title,
      isFeature,
      withDiagnostics,
      sessionId,
      rewritten,
    }: ReportGiven,
  ): Promise<WrittenReport> {
    const { problemReport } = at.host;
    const diagnostics = withDiagnostics
      ? await problemReport.diagnostics({
          sessionId,
          failure: null,
          screen: "",
        })
      : null;
    const draft = await problemReport.draft({
      words,
      diagnostics: diagnostics?.text ?? null,
    });
    const type = isFeature ? "Feature" : draft.type;
    const asked = { title: title ?? draft.title, type };
    if (!rewritten) {
      return this.reported(draft, asked);
    }
    const writer = await this.writerOf(at);
    at.say(
      `${writer} writes it from your words. --as-is keeps them as they are.`,
    );
    const written = await this.rewritten(at, {
      ...this.reported(draft, asked),
      writer,
    });
    return written === null
      ? this.reported(draft, asked)
      : this.reported(
          { ...written, hidden: [...draft.hidden, ...written.hidden] },
          {
            title: title ?? written.title,
            type: isFeature ? "Feature" : written.type,
          },
        );
  }

  private async writerOf({ host }: RunnerPlace): Promise<string> {
    const { agents } = await host.agentProvider.list();
    for (const { id, capabilities, shortLabel } of agents) {
      if (capabilities.includes("print")) {
        const { installation } = await host.agentProvider.find({ agent: id });
        if (installation !== null) {
          return shortLabel;
        }
      }
    }
    return "An agent";
  }

  private reported(
    draft: WrittenReport["draft"],
    { title, type }: Pick<Report, "title" | "type">,
  ): WrittenReport {
    return {
      draft,
      report: {
        title,
        type,
        sections: draft.sections.map(({ kind, text }) => ({ kind, text })),
      },
    };
  }

  private async rewritten(
    at: RunnerPlace,
    { report, writer }: WrittenReport & { writer: string },
  ): Promise<WrittenReport["draft"] | null> {
    const { signal } = at;
    const writing = await at.host.problemReport.watchWriting(
      { draft: report },
      { signal },
    );
    for await (const written of writing) {
      if (written.kind === "unavailable") {
        break;
      }
      const { draft, duplicates, hidden } = written;
      if (duplicates.length > 0) {
        at.say(
          [
            "It may be known already:",
            ...duplicates.map(
              ({ number, title, url }) =>
                `  #${String(number)} ${title}  ${url}`,
            ),
          ].join("\n"),
          { duplicates },
        );
      }
      return { ...draft, hidden };
    }
    at.say(`${writer} could not write it: these are your own words.`);
    return null;
  }
}
