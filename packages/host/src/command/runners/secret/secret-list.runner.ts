import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { type Column, table } from "@repo/host/command/command-text";
import { EVERY_ORGANIZATION_SAID } from "@repo/host/command/secret-space";
import { audienceIn, audienceNames } from "@repo/host/command/task-audience";
import type { KeptSecretInSpace, SecretsBySpace } from "@repo/sdk";

type ListedSecret = Omit<KeptSecretInSpace, "preview">;

interface ListedSecrets {
  readonly overview: SecretsBySpace;
  readonly rows: readonly ListedSecret[];
  readonly organization: Column<ListedSecret>[];
}

function organizationColumn(
  names: ReadonlyMap<string, string>,
): Column<ListedSecret> {
  return {
    head: "organization",
    cell: ({ orgId, common }) =>
      common ? EVERY_ORGANIZATION_SAID : audienceIn(names, orgId),
    spare: true,
  };
}

async function secretsOf(at: RunnerPlace): Promise<ListedSecrets> {
  const [overview, names] = await Promise.all([
    at.actor.kind === "person"
      ? at.host.flowSecret.listInEverySpace()
      : at.host.flowSecret.list({ from: { taskId: at.own.taskId } }),
    audienceNames(at.host),
  ]);
  const rows = overview.kept.map(({ preview: _, ...secret }) => secret);
  const common = rows.some((secret) => secret.common);
  const shown = at.actor.kind === "person" ? names.size > 0 || common : common;
  return {
    overview,
    rows,
    organization: shown ? [organizationColumn(names)] : [],
  };
}

function placeText({ place, file, fileOffered }: SecretsBySpace): string {
  if (place === null) {
    return fileOffered
      ? `There is no keychain here. To keep secrets in ${file}, readable by you only: verdikt secret keep-in-file`
      : "Verdikt has nowhere to keep a secret on this device.";
  }
  return place === "file" ? `Kept in ${file}.` : "Kept in the keychain.";
}

export class SecretListRunner implements CommandRunner<"secret list"> {
  public async plan({ at }: RunnerInput<"secret list">): Promise<CommandPlan> {
    const { overview, rows, organization } = await secretsOf(at);
    const { shell, unreadable } = overview;
    return show(
      { ...overview, kept: rows },
      [
        unreadable
          ? "The secrets it keeps cannot be read now: unlock your keychain."
          : table<ListedSecret>(rows, {
              none: "No secret is kept.",
              columns: [
                { head: "secret", cell: ({ name }) => name },
                ...organization,
                {
                  head: "for",
                  cell: ({ flows }) => flows?.join(", ") ?? "every flow",
                },
                { head: "used by", cell: ({ usedBy }) => usedBy.join(", ") },
                { head: "set", cell: ({ setAt }) => setAt },
                { head: "used", cell: ({ usedAt }) => usedAt },
              ],
            }),
        ...(shell.length === 0
          ? []
          : [
              `Set by your shell: ${shell.map(({ name }) => name).join(", ")}.`,
            ]),
        ...(rows.length === 0 && overview.place !== null && !unreadable
          ? []
          : [placeText(overview)]),
      ].join("\n\n"),
    );
  }
}
