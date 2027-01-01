import { bytesText } from "@repo/host/command/amounts";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { keptText } from "@repo/host/command/kept-text";

export class StoragePoliciesRunner implements CommandRunner<"storage policies"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"storage policies">): Promise<CommandPlan> {
    const { id: orgId } = await at.names.organization(shared.organization);
    const policies = await at.host.insights.storagePolicies({ orgId });
    const { maxBytes } = policies.limit;
    const kinds = table(policies.kinds, {
      none: "No policy.",
      columns: [
        { head: "kind", cell: ({ kind }) => kind },
        { head: "keeps", cell: keptText },
        { head: "when full", cell: ({ whenFull }) => whenFull },
        {
          head: "deletes on",
          cell: ({ pending }) => pending?.effectiveAt ?? null,
        },
      ],
    });
    const limit = maxBytes === null ? "no limit" : bytesText(maxBytes);
    return show(policies, `${kinds}\n\nAll kinds together: ${limit}.`);
  }
}
