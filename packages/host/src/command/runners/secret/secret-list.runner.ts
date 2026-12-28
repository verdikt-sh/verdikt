import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import type { KeptSecret, SecretOverview } from "@repo/sdk";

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
    const overview = await at.host.flowSecret.list();
    const { kept, shell, unreadable } = overview;
    const names = kept.map(({ preview: _, ...secret }) => secret);
    return show(
      { ...overview, kept: names },
      [
        unreadable
          ? "The secrets it keeps cannot be read now: unlock your keychain."
          : table<Omit<KeptSecret, "preview">>(names, {
              none: "No secret is kept.",
              columns: [
                { head: "secret", cell: ({ name }) => name },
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
        ...(names.length === 0 && overview.place !== null && !unreadable
          ? []
          : [placeText(overview)]),
      ].join("\n\n"),
    );
  }
}
