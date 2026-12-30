import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped, notFound } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import {
  type NamedAmong,
  type NamedObject,
  objectNamed,
  objectNamedOrNull,
} from "@repo/host/command/object-names";
import { RepoHere } from "@repo/host/command/repo-here";
import type {
  LastToolCallInSpace,
  ToolCall,
  ToolCallInSpace,
  ToolCallsInEverySpaceInput,
  ToolDetail,
  ToolSummary,
} from "@repo/sdk";

export interface ToolPlaceOptions {
  readonly repo: string | null;
  readonly personal: boolean;
}

export interface NamedTool extends NamedObject {
  readonly repoId: string | null;
  readonly tool: ToolSummary;
}

export interface NamedCall extends NamedObject {
  readonly call: ToolCall;
}

const LIST = "verdikt tool list";
const UUID = /^[0-9a-f-]{36}$/u;
const CALLS_AT_MOST = 100;

export async function lastCallsOfEverySpace(
  at: Pick<RunnerPlace, "host">,
): Promise<LastToolCallInSpace[]> {
  const { calls } = await at.host.tool.lastCallsInEverySpace();
  return calls.toSorted((one, other) =>
    other.call.createdAt.localeCompare(one.call.createdAt),
  );
}

export async function callsOfEverySpace(
  at: Pick<RunnerPlace, "host">,
  input: ToolCallsInEverySpaceInput,
): Promise<ToolCallInSpace[]> {
  const { calls } = await at.host.tool.callsInEverySpace(input);
  return calls;
}

function named(
  tools: readonly ToolSummary[],
  repoId: string | null,
): NamedTool[] {
  return tools.map((tool) => ({
    id: `${tool.name}@${repoId ?? "personal"}`,
    title: tool.name,
    said:
      tool.repoName === null
        ? `${tool.name} (personal)`
        : `${tool.name} (${tool.repoName})`,
    repoId,
    tool,
  }));
}

export function callOf(call: ToolCall): NamedCall {
  return { id: call.id, title: call.name, call };
}

function among(calls: readonly ToolCall[]): NamedAmong<NamedCall> {
  return {
    kind: "call",
    list: "verdikt tool calls",
    objects: [
      ...new Map(calls.map((call) => [call.id, callOf(call)])).values(),
    ],
  };
}

export class ToolNames {
  public constructor(private readonly at: RunnerPlace) {}

  public async placed({
    repo,
    personal,
  }: ToolPlaceOptions): Promise<NamedTool[][]> {
    if (personal && repo !== null) {
      throw mistyped(
        "A personal tool is of no repo: give --personal or --repo, not both.",
        "verdikt help tool",
      );
    }
    const repos = new RepoHere(this.at);
    const [every, here] = await Promise.all([
      this.at.host.tool.groups(),
      personal ? null : repo === null ? repos.find() : repos.named(repo),
    ]);
    const groups = every.groups.map(({ repoId, tools }) => ({
      repoId,
      tools: named(tools, repoId),
    }));
    const own = groups.flatMap(({ repoId, tools }) =>
      repoId === here?.id ? tools : [],
    );
    if (repo !== null) {
      return [own];
    }
    const mine = named(every.personal, null);
    return personal
      ? [mine]
      : [
          own,
          mine,
          groups.flatMap(({ repoId, tools }) =>
            repoId === here?.id ? [] : tools,
          ),
        ];
  }

  public async find(
    word: string,
    options: ToolPlaceOptions,
  ): Promise<NamedTool> {
    const places = await this.placed(options);
    for (const objects of places) {
      const found = objects.find(({ title }) => title === word);
      if (
        found !== undefined &&
        objects.filter(({ title }) => title === word).length === 1
      ) {
        return found;
      }
    }
    return objectNamed(word, {
      kind: "tool",
      objects: places.flat(),
      list: LIST,
    });
  }

  public async read(
    word: string,
    options: ToolPlaceOptions,
  ): Promise<NamedTool & { readonly detail: ToolDetail }> {
    const found = await this.find(word, options);
    const detail = await this.at.host.tool.get({
      repoId: found.repoId,
      name: found.tool.name,
    });
    if (detail === null) {
      throw notFound(`The tool ${quoted(found.title)} is gone.`, LIST);
    }
    return { ...found, detail };
  }

  public async call(word: string): Promise<{ id: string; title: string }> {
    if (UUID.test(word)) {
      return { id: word, title: word };
    }
    const { host, own } = this.at;
    const [last, ofTask] = await Promise.all([
      lastCallsOfEverySpace(this.at),
      own.taskId === null
        ? { calls: [] }
        : host.tool.taskCalls({ taskId: own.taskId }),
    ]);
    const known = [...last.map(({ call }) => call), ...ofTask.calls];
    const found = objectNamedOrNull(word, among(known));
    if (found !== null) {
      return found;
    }
    const older = await Promise.all(
      last.map(({ repoId, call: { name, level } }) =>
        callsOfEverySpace(this.at, {
          repoId,
          name,
          level,
          limit: CALLS_AT_MOST,
        }),
      ),
    );
    return objectNamed(word, among([...known, ...older.flat()]));
  }
}

export function toolLine(
  verb: string,
  { title, repoId, tool }: NamedTool,
): string {
  const place =
    repoId === null
      ? " --personal"
      : ` --repo ${shellWord(tool.repoName ?? repoId)}`;
  return `verdikt tool ${verb}${place} ${shellWord(title)}`;
}
