import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { FlowNames, startLine } from "@repo/host/command/flow-names";
import { blockersOf, scriptSaid } from "@repo/host/command/script-review";

const SETUP_FIRST =
  "The setup script of the repo, .verdikt/launch.sh, runs first.";

export class FlowReadyRunner implements CommandRunner<"flow ready"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"flow ready">): Promise<CommandPlan> {
    const { flow, repo, input, needs } = await new FlowNames(at).launch(
      words.flow,
      options,
    );
    const [check, { found: setupScript }] = await Promise.all([
      at.host.flow.prepare(input),
      at.host.flow.findLaunchScript({
        repoId: repo.id,
        startRef: input.startRef,
      }),
    ]);
    const blockers = [
      ...(check.flow === null && check.refused === null
        ? [
            `It is not valid. See its problem with: verdikt flow show ${shellWord(flow.said)}`,
          ]
        : []),
      ...(needs === null ? [] : [needs]),
      ...flow.entry.notReadyIn
        .filter(({ repoPath }) => repoPath === repo.root)
        .map(({ problem }) => problem),
      ...blockersOf(needs === null ? check : { ...check, refused: null }),
      ...(check.flow === null || check.questions.length === 0
        ? []
        : [
            `Its scripts wait to be trusted (${check.questions.map(scriptSaid).join(", ")}): verdikt flow trust ${shellWord(flow.said)} --repo ${shellWord(repo.name)}${options.branch === null ? "" : ` --branch ${shellWord(options.branch)}`}`,
          ]),
    ];
    return show(
      {
        ready: blockers.length === 0,
        ...check,
        setupScript,
        notReadyIn: flow.entry.notReadyIn,
      },
      blockers.length === 0
        ? [
            `${quoted(flow.title)} can start in ${quoted(repo.name)}.`,
            ...(setupScript ? [SETUP_FIRST] : []),
            startLine(flow, {
              repo: repo.name,
              input: options.input,
              branch: options.branch,
            }),
          ].join("\n")
        : [
            `${quoted(flow.title)} cannot start yet in ${quoted(repo.name)}.`,
            ...blockers,
          ].join("\n"),
    );
  }
}
