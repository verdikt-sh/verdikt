import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { type Column, table } from "@repo/host/command/command-text";
import { audienceIn, audienceNames } from "@repo/host/command/task-audience";
import type { KeptSecret, KeptSecretInSpace, SecretOverview } from "@repo/sdk";

type ListedSecret = Omit<KeptSecret, "preview"> & {
  readonly orgId: string | null;
};

interface ListedSecrets {
  readonly overview: SecretOverview;
  readonly rows: readonly ListedSecret[];
  readonly organization: Column<ListedSecret>[];
}

function rowsOf(
  kept: readonly (KeptSecret | KeptSecretInSpace)[],
): ListedSecret[] {
  return kept.map(({ preview: _, ...secret }) => ({
    ...secret,
    orgId: "orgId" in secret ? secret.orgId : null,
  }));
}

async function secretsOf(at: RunnerPlace): Promise<ListedSecrets> {
  if (at.actor.kind !== "person") {
    const overview = await at.host.flowSecret.list({
      from: { taskId: at.own.taskId },
    });
    return { overview, rows: rowsOf(overview.kept), organization: [] };
  }
  const [overview, names] = await Promise.all([
    at.host.flowSecret.listInEverySpace(),
    audienceNames(at.host),
  ]);
  return {
    overview,
    rows: rowsOf(overview.kept),
    organization:
      names.size === 0
        ? []
        : [
            {
              head: "organization",
              cell: ({ orgId }) => audienceIn(names, orgId),
              spare: true,
            },
          ],
  };
}

function placeText({ place, file, fileOffered }: SecretOverview): string {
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
    const { kept, shell, unreadable } = overview;
    return show(
      { ...overview, kept: kept.map(({ preview: _, ...secret }) => secret) },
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
