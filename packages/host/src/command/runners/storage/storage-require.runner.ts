import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { sendKindSchema, sendRuleSchema } from "@repo/sdk";

const HELP = "verdikt help storage require";

export class StorageRequireRunner implements CommandRunner<"storage require"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"storage require">): Promise<CommandPlan> {
    const kind = sendKindSchema.safeParse(words.kind).data;
    const rule = sendRuleSchema.safeParse(words.rule).data;
    if (kind === undefined || rule === undefined) {
      throw mistyped(
        `Say one of ${sendKindSchema.options.join(", ")}, then ${sendRuleSchema.options.join(", ")}.`,
        HELP,
      );
    }
    const { id: orgId, title } = await at.names.organization(
      shared.organization,
    );
    const { revision } = await at.host.deviceStorage.sendRules({ orgId });
    return {
      kind: "do",
      calls: [
        planned("deviceStorage.setSendRule", {
          input: { orgId, kind, rule, revision: revision ?? 0 },
          about: { title: kind, detail: `${rule}, for ${title}` },
        }),
      ],
    };
  }
}
