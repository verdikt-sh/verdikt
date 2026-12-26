import { sequenceTextOf } from "./law-failure.mts";
import type { NightReport, ReportedFailure } from "./night-report.mts";
import type { GapEntry } from "./night-state.mts";
import type { NotRun } from "./night-task.mts";

const GIGABYTE = 1024 ** 3;
const LISTED = 15;
const LONGEST_WHY = 240;

function count(amount: number, noun: string): string {
  return `${String(amount)} ${noun}${amount === 1 ? "" : "s"}`;
}

function listed(lines: readonly string[]): string[] {
  const more = lines.length - LISTED;
  return more > 0
    ? [...lines.slice(0, LISTED), `- and ${String(more)} more in report.json`]
    : [...lines];
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : [`## ${title}`, "", ...lines, ""];
}

function oneLine(text: string): string {
  const flat = text.replaceAll(/\s+/gu, " ").trim();
  return flat.length > LONGEST_WHY ? `${flat.slice(0, LONGEST_WHY)}…` : flat;
}

function gigabytes(bytes: number): string {
  return `${(bytes / GIGABYTE).toFixed(1)} GB`;
}

function bugLines({
  failure,
  fingerprint,
  replays,
  novelty,
  firstSeen,
  otherSequences,
  alike,
  foundBy,
}: ReportedFailure): string[] {
  const { broken, passed, other } = replays;
  const others = new Set([
    ...otherSequences,
    ...alike.map(({ sequence }) => sequence),
  ]).size;
  const met = foundBy.length === 0 ? "" : `, met by ${foundBy.join(" and ")}`;
  return [
    `### ${failure.oracle}: \`${failure.law}\``,
    "",
    `- ${novelty}, \`${fingerprint}\`, first seen ${firstSeen}${met}`,
    `- Law: ${oneLine(failure.statement)}`,
    `- Shortest sequence: ${oneLine(sequenceTextOf(failure))}`,
    `- Replayed alone: broken ${String(broken)}, passed ${String(passed)}, no verdict ${String(other)}`,
    ...(others === 0
      ? []
      : [
          `- Also broken by ${count(others, "other sequence")}, in report.json`,
        ]),
    "",
    "```sh",
    `cd ${failure.packageDir} && ${failure.replay}`,
    "```",
    "",
  ];
}

function knownLine({
  failure,
  fingerprint,
  nights,
  alike,
}: ReportedFailure): string {
  const fresh = alike.filter(({ novelty }) => novelty === "new").length;
  const more =
    fresh === 0
      ? ""
      : `, and ${count(fresh, "new sequence")} that may be another bug, in report.json`;
  return `- ${failure.oracle}: \`${failure.law}\`, \`${fingerprint}\`, night ${String(nights)}${more}`;
}

function failureLine({
  failure,
  fingerprint,
  novelty,
  replays: { broken, passed, other, problem },
}: ReportedFailure): string {
  const why = problem === null ? "" : `: ${oneLine(problem)}`;
  return `- ${failure.oracle}: \`${failure.law}\`, \`${fingerprint}\`, ${novelty}, broken ${String(broken)} of ${String(broken + passed + other)} replays${why}`;
}

function coverageTable({ coverage }: NightReport): string[] {
  if (coverage.length === 0) return [];
  return [
    "| Oracle | Run | Everything up to | Left out | Stopped by | Sequences | Seconds |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...coverage.map((one) => {
      const depth =
        one.completedDepth === null
          ? "none"
          : count(one.completedDepth, one.depthUnit);
      const rest =
        one.leftOut === 0
          ? ", nothing left beyond"
          : ", nothing left but what is left out";
      const beyond = one.isEverySequenceSeen ? rest : "";
      const leftOut =
        one.leftOut === 0
          ? "nothing"
          : `what starts with ${count(one.leftOut, "failing sequence")}`;
      return `| ${one.oracle} | ${one.kind} | ${depth}${beyond} | ${leftOut} | ${one.stoppedBy} | ${one.histories.toLocaleString("en-US")} | ${String(one.seconds)} |`;
    }),
  ];
}

function randomLines({ random }: NightReport): string[] {
  if (random.length === 0) return [];
  const histories = random.reduce((sum, one) => sum + one.histories, 0);
  const seeds = random.reduce((sum, one) => sum + one.seeds.length, 0);
  return [
    `${histories.toLocaleString("en-US")} random histories over ${count(random.length, "oracle spec")}, ${count(seeds, "seed")}, recorded in report.json.`,
  ];
}

function gapLine(gap: GapEntry): string {
  const { owns, line, operator, original, replacement } = gap;
  return `- \`${owns}:${String(line)}\` ${operator}: \`${oneLine(original)}\` to \`${oneLine(replacement)}\`, seen by none of ${gap.checkedAgainst}`;
}

function gapLines({ gaps, gapChecks, closedGaps }: NightReport): string[] {
  const judged = gapChecks.reduce((sum, one) => sum + one.judged, 0);
  if (judged === 0) return [];
  const mutants = gapChecks.reduce((sum, one) => sum + one.mutants, 0);
  const fresh = gaps.filter(({ novelty }) => novelty === "new");
  return [
    `${String(judged)} of ${count(mutants, "mutant")} judged over ${count(gapChecks.length, "changed file")}: ${count(fresh.length, "new gap")}, ${String(gaps.length - fresh.length)} known, ${String(closedGaps)} closed.`,
    "",
    ...listed(fresh.map(gapLine)),
  ];
}

function notRunLines(notRun: readonly NotRun[]): string[] {
  const groups = new Map<string, string[]>();
  for (const { kind, name, why } of notRun) {
    const group = `${kind}: ${why}`;
    groups.set(group, [...(groups.get(group) ?? []), name]);
  }
  return [...groups].map(([group, names]) => {
    const [first = ""] = names;
    return names.length === 1
      ? `- ${group} (${first})`
      : `- ${group} (${String(names.length)}, such as ${first})`;
  });
}

function headline(report: NightReport): string[] {
  const { status, bugs, unstable, updatedAt, memory } = report;
  const fresh = bugs.filter(({ novelty }) => novelty !== "known");
  const states = {
    finished: "The night ran to its end.",
    interrupted: "The night was interrupted.",
    running: `The night is still running, or was killed: last written at ${updatedAt}.`,
  };
  const stops =
    memory.stopped.length === 0
      ? ""
      : `, ${String(memory.stopped.length)} stopped to stay within it`;
  return [
    states[status],
    "",
    `- ${count(fresh.length, "new bug")}, ${count(bugs.length - fresh.length, "known bug")} still there, ${count(report.gone.length, "bug")} gone, ${count(unstable.length, "unstable failure")}`,
    `- ${count(report.hung.length, "hung run")}, ${count(report.broken.length, "run")} broken without a law`,
    `- Memory: ${gigabytes(memory.peakBytes)} at most of ${gigabytes(memory.limitBytes)}${stops}`,
    `- Code: \`${report.commit}\`, ${count(report.changedFiles, "file")} not committed`,
    "",
  ];
}

export function summaryOf(report: NightReport): string {
  const fresh = report.bugs.filter(({ novelty }) => novelty !== "known");
  const known = report.bugs.filter(({ novelty }) => novelty === "known");
  return [
    `# Oracle night of ${report.night}`,
    "",
    ...headline(report),
    ...section("New bugs", fresh.flatMap(bugLines)),
    ...section("Known bugs, still there", listed(known.map(knownLine))),
    ...section(
      "Gone",
      listed(
        report.gone.map(
          ({ fingerprint, known: { failure } }) =>
            `- ${failure.oracle}: \`${failure.law}\`, \`${fingerprint}\``,
        ),
      ),
    ),
    ...section(
      "Accepted",
      report.accepted.map(
        ({ oracle, law, reason, source, met }) =>
          `- ${oracle}: \`${law}\`, met ${count(met, "time")}: ${oneLine(reason)} (${source})`,
      ),
    ),
    ...section("Unstable", listed(report.unstable.map(failureLine))),
    ...section("Not confirmed", [
      ...listed(report.unconfirmed.map(failureLine)),
      ...listed(
        report.notRechecked.map(
          ({ fingerprint, known: { failure }, why }) =>
            `- ${failure.oracle}: \`${failure.law}\`, \`${fingerprint}\`, known: ${oneLine(why)}`,
        ),
      ),
    ]),
    ...section(
      "Hung",
      listed(
        report.hung.map(
          ({ kind, name, afterSeconds, completedDepth, folder }) =>
            `- ${kind}, ${name}: stopped after ${String(afterSeconds)} s, last completed depth ${completedDepth === null ? "none" : String(completedDepth)}, log in \`${folder}\``,
        ),
      ),
    ),
    ...section(
      "Broken without a law",
      listed(
        report.broken.map(
          ({ kind, name, why, times }) =>
            `- ${kind}, ${name}, ${count(times, "time")}: ${oneLine(why)}`,
        ),
      ),
    ),
    ...section("Covered", coverageTable(report)),
    ...section(
      "Calibrations cut",
      listed(
        report.cutCalibrations.map(({ name, why }) => `- ${name}: ${why}`),
      ),
    ),
    ...section("Random histories", randomLines(report)),
    ...section("Gaps found by mutation", gapLines(report)),
    ...section("Not run", listed(notRunLines(report.notRun))),
  ].join("\n");
}
