import type { RunnerPlace } from "@repo/host/command/command-plan";
import { startRefOf } from "@repo/host/command/repo-here";
import type { FlowEntry, Repo } from "@repo/sdk";

export type SecretInputs = ReadonlySet<string> | null;

export type InputValues = Readonly<Record<string, string>>;

type FlowRead = Pick<FlowEntry, "name" | "inputs">;

const NOT_SHOWN = "value not shown";

export function secretInputsIn(
  flows: readonly FlowRead[],
  flowName: string,
): SecretInputs {
  const found = flows.filter(({ name }) => name === flowName);
  return found.length === 0
    ? null
    : new Set(
        found
          .flatMap(({ inputs }) => inputs)
          .filter(({ secret }) => secret)
          .map(({ name }) => name),
      );
}

export async function secretInputsOf(
  { host }: Pick<RunnerPlace, "host">,
  {
    repo,
    flowName,
  }: { repo: Pick<Repo, "id" | "startBranch">; flowName: string },
): Promise<SecretInputs> {
  const { flows } = await host.flow.list({
    repoId: repo.id,
    startRef: startRefOf(repo, null),
    taskId: null,
  });
  return secretInputsIn(flows, flowName);
}

function whole(value: string | undefined): string {
  if (value === undefined) {
    return "none";
  }
  return value === "" ? '""' : value.replaceAll(/\r\n|[\n\r]/gu, "\n  ");
}

export function isHidden(name: string, secrets: SecretInputs): boolean {
  return secrets === null || secrets.has(name);
}

export function inputsSaid(
  inputs: InputValues | null,
  secrets: SecretInputs,
): string[] {
  return Object.entries(inputs ?? {}).map(
    ([name, value]) =>
      `Input ${name}: ${isHidden(name, secrets) ? NOT_SHOWN : whole(value)}`,
  );
}

export function inputChangesSaid(
  { from, to }: { from: InputValues; to: InputValues },
  secrets: SecretInputs,
): string[] {
  const names = new Set([...Object.keys(from), ...Object.keys(to)]);
  return [...names]
    .filter((name) => from[name] !== to[name])
    .map((name) =>
      isHidden(name, secrets)
        ? `Input ${name}: ${NOT_SHOWN}`
        : `Input ${name}: from ${whole(from[name])} to ${whole(to[name])}`,
    );
}
