import { Injectable } from "@nestjs/common";
import type { KeptGiven } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  FailedToolCall,
  NotedFriction,
  ToolTroubles,
} from "@repo/core/modules/tool/domain/tool-trouble/tool-trouble.types";

const FAILURE_LONGEST = 800;
const GIVEN_LONGEST = 300;
const MINUTE_END = 16;

const CALLERS: Readonly<Record<FailedToolCall["caller"], string>> = {
  person: "by a person",
  agent: "by an agent",
  flow: "by a flow",
};

function cut(text: string, longest: number): string {
  return text.length <= longest ? text : `${text.slice(0, longest)}…`;
}

function minuteOf(at: Date): string {
  return `${at.toISOString().slice(0, MINUTE_END)}Z`;
}

function nounOf(count: number, noun: string): string {
  return count === 1 ? noun : `${noun}s`;
}

@Injectable()
export class ToolTroubleDomainService {
  public textOf(troubles: ToolTroubles): string {
    return [...this.callLines(troubles), ...this.frictionLines(troubles)].join(
      "\n",
    );
  }

  public unreadSince(text: string): string {
    return `--since does not read ${JSON.stringify(text)}. Write 12h, 7d or 2w, or a past day such as 2026-12-01.`;
  }

  private callLines({ since, calls, hasMoreCalls }: ToolTroubles): string[] {
    const start = minuteOf(since);
    if (calls.length === 0) {
      return [`No failed run since ${start}.`];
    }
    const runs = `${String(calls.length)} ${hasMoreCalls ? "latest " : ""}${nounOf(calls.length, "failed run")}`;
    const title = hasMoreCalls
      ? `The ${runs} since ${start}, older ones are left out:`
      : `${runs} since ${start}, the latest first:`;
    return [title, "", ...calls.flatMap((call) => [...this.linesOf(call), ""])];
  }

  private linesOf(call: FailedToolCall): string[] {
    const given = this.givenOf(call.given);
    const failure =
      call.failure === null
        ? []
        : cut(call.failure, FAILURE_LONGEST).split("\n");
    return [
      [
        call.tool,
        minuteOf(call.at),
        CALLERS[call.caller],
        this.endingOf(call),
      ].join("  "),
      ...(given === "" ? [] : [`  given: ${cut(given, GIVEN_LONGEST)}`]),
      ...failure.map((line) => `  ${line}`),
    ];
  }

  private endingOf({ ending, exitCode }: FailedToolCall): string {
    return ending === "code" && exitCode !== null
      ? `exit code ${String(exitCode)}`
      : (ending ?? "unknown ending");
  }

  private givenOf({ values, arguments: given }: KeptGiven): string {
    return [
      ...Object.entries(values).map(
        ([name, each]) =>
          `${name}=${each.map((value) => JSON.stringify(value)).join(",")}`,
      ),
      ...given.map((value) => JSON.stringify(value)),
    ].join(" ");
  }

  private frictionLines({
    frictions,
    hasMoreFrictions,
  }: ToolTroubles): string[] {
    if (frictions.length === 0) {
      return ["No friction noted since then."];
    }
    const noted = `${String(frictions.length)} ${hasMoreFrictions ? "latest " : ""}${nounOf(frictions.length, "friction")} noted by agents since then`;
    const title = hasMoreFrictions
      ? `The ${noted}, older ones are left out:`
      : `${noted}, the latest first:`;
    return [title, ...frictions.map((friction) => this.lineOf(friction))];
  }

  private lineOf({ at, sentence }: NotedFriction): string {
    return `- ${minuteOf(at)}  ${sentence.replaceAll(/\s+/gu, " ")}`;
  }
}
