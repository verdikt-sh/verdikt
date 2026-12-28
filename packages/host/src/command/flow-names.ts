import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { shellWord } from "@repo/host/command/command-text";
import { namedValues } from "@repo/host/command/named-values";
import {
  type NamedAmong,
  type NamedObject,
  objectNamed,
  objectNamedOrNull,
} from "@repo/host/command/object-names";
import { RepoHere, startRefOf } from "@repo/host/command/repo-here";
import {
  AS_PREFERRED,
  sessionChoices,
} from "@repo/host/command/session-choices";
import type {
  FlowEntry,
  FlowGroup,
  FlowSummary,
  PrepareFlowInput,
  Repo,
} from "@repo/sdk";

export interface NamedFlow extends NamedObject {
  readonly entry: FlowSummary & Pick<FlowEntry, "notReadyIn">;
  readonly said: string;
  readonly repoPath: string | null;
}

export interface LaunchOptions {
  readonly repo: string | null;
  readonly input: readonly string[];
  readonly branch: string | null;
  readonly local: boolean;
}

export interface FlowOnBranch {
  readonly flow: NamedFlow;
  readonly repo: Repo;
  readonly startRef: string | null;
}

export interface FlowLaunch {
  readonly flow: NamedFlow;
  readonly repo: Repo;
  readonly input: PrepareFlowInput;
  readonly needs: string | null;
}

const LIST = "verdikt flow list";

export function brokenFlow(
  { name, problem }: Pick<FlowEntry, "name" | "problem">,
  said: string,
): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.FLOW_BROKEN",
    message: [
      `The flow "${name}" cannot start: it is not valid.`,
      ...(problem === null ? [] : [problem]),
    ].join("\n"),
    help: `verdikt flow show ${shellWord(said)}`,
  });
}

export function neededInputs(
  { inputs }: Pick<FlowEntry, "inputs">,
  given: Readonly<Record<string, string>>,
): string | null {
  const needed = inputs.filter(
    ({ name, required, default: fallback }) =>
      required && fallback === null && (given[name] ?? "").trim() === "",
  );
  return needed.length === 0
    ? null
    : `It needs ${needed.map(({ name }) => `--input ${name}=<value>`).join(" ")}.`;
}

export interface StartLineOptions {
  readonly input?: readonly string[];
  readonly branch?: string | null;
}

export function startLine(
  { entry }: Pick<NamedFlow, "entry">,
  {
    repo,
    input = [],
    branch = null,
  }: { repo: string | null } & StartLineOptions,
): string {
  const given = new Set(input.map((word) => word.split("=", 1)[0]));
  const needed = entry.inputs.filter(
    ({ name, required, default: fallback }) =>
      required && fallback === null && !given.has(name),
  );
  return [
    `Next: verdikt task new ${shellWord(entry.token)}`,
    ...input.map((word) => `--input ${shellWord(word)}`),
    ...needed.map(({ name }) => `--input ${name}=<value>`),
    ...(repo === null ? [] : [`--repo ${shellWord(repo)}`]),
    ...(branch === null ? [] : [`--branch ${shellWord(branch)}`]),
  ].join(" ");
}

function flowsOf(groups: readonly FlowGroup[]): NamedFlow[] {
  const names = groups.flatMap(({ flows }) => flows.map(({ name }) => name));
  return groups.flatMap(({ flows, repoPath, label }) =>
    flows.map((entry): NamedFlow => {
      const placed = `${label}/${entry.name}`;
      return {
        id: entry.id,
        title: entry.name,
        also: [entry.token, placed],
        said:
          names.filter((name) => name === entry.name).length > 1
            ? placed
            : entry.name,
        entry,
        repoPath,
      };
    }),
  );
}

export class FlowNames {
  private readonly repos: RepoHere;

  public constructor(private readonly at: RunnerPlace) {
    this.repos = new RepoHere(at);
  }

  public async find(
    word: string,
    repoWord: string | null = null,
  ): Promise<NamedFlow> {
    return objectNamed(word, await this.among(word, repoWord));
  }

  public async onBranch(
    word: string,
    { repo: repoWord, branch }: Pick<LaunchOptions, "repo" | "branch">,
  ): Promise<FlowOnBranch> {
    const among = await this.among(word, repoWord);
    const known = objectNamedOrNull(word, among);
    if (branch === null) {
      const flow = known ?? objectNamed(word, among);
      return { flow, repo: await this.repoOf(flow, repoWord), startRef: null };
    }
    const repo =
      known === null
        ? await this.repos.named(repoWord)
        : await this.repoOf(known, repoWord);
    const startRef = await this.repos.branch(repo, branch);
    const { flows } = await this.at.host.flow.list({
      repoId: repo.id,
      startRef,
      taskId: null,
    });
    const flow = objectNamed(word, {
      ...among,
      objects: flows.map((entry): NamedFlow => {
        const { id, name, token, repoPath } = entry;
        return {
          id,
          title: name,
          also: [token, `${repo.name}/${name}`],
          said: name,
          repoPath,
          entry: {
            ...entry,
            notReadyIn: known?.id === id ? known.entry.notReadyIn : [],
          },
        };
      }),
    });
    return { flow, repo, startRef };
  }

  private async among(
    word: string,
    repoWord: string | null,
  ): Promise<NamedAmong<NamedFlow>> {
    const [{ groups }, asked] = await Promise.all([
      this.at.host.flow.groups(),
      repoWord === null ? null : this.repos.named(repoWord),
    ]);
    const objects = flowsOf(groups);
    const root = asked === null ? (await this.repos.find())?.root : asked.root;
    const here = objects.filter(({ repoPath }) => repoPath === root);
    const elsewhere = objects.filter(({ repoPath }) =>
      asked === null ? repoPath !== root : repoPath === null,
    );
    const isHere = here.some(({ id, title, also }) =>
      [id, title, ...(also ?? [])].includes(word),
    );
    return {
      kind: "flow",
      list: LIST,
      objects: isHere ? here : [...here, ...elsewhere],
    };
  }

  public async saidOf(id: string): Promise<string> {
    const { groups } = await this.at.host.flow.groups();
    return flowsOf(groups).find((flow) => flow.id === id)?.said ?? id;
  }

  public async launch(
    word: string,
    options: LaunchOptions,
  ): Promise<FlowLaunch> {
    const { flow, repo, startRef } = await this.onBranch(word, options);
    const choices = await sessionChoices(this.at, AS_PREFERRED);
    const inputs = namedValues(options.input, {
      option: "input",
      help: `verdikt flow show ${shellWord(flow.said)}`,
    });
    const unknown = Object.keys(inputs).find(
      (name) => !flow.entry.inputs.some((input) => input.name === name),
    );
    if (unknown !== undefined) {
      throw mistyped(
        `The flow "${flow.title}" has no input "${unknown}".`,
        `verdikt flow show ${shellWord(flow.said)}`,
      );
    }
    return {
      flow,
      repo,
      needs: neededInputs(flow.entry, inputs),
      input: {
        repoId: repo.id,
        prompt: flow.entry.token,
        inputs: Object.keys(inputs).length === 0 ? null : inputs,
        from: options.local ? "local" : "base",
        ...choices,
        startRef: startRefOf(repo, startRef),
        taskId: null,
      },
    };
  }

  public async repoOf(
    { repoPath }: NamedFlow,
    word: string | null,
  ): Promise<Repo> {
    if (word === null && repoPath !== null) {
      const { repos } = await this.at.host.repo.list();
      const own = repos.find(({ root }) => root === repoPath);
      if (own !== undefined) {
        return own;
      }
    }
    return this.repos.named(word);
  }
}
