import { bytesOf, bytesText, daysOf } from "@repo/host/command/amounts";
import {
  type CommandPlan,
  type CommandRunner,
  type InputAt,
  isAnswerOf,
  type OutputAt,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { keptText } from "@repo/host/command/kept-text";
import { storedKindOf } from "@repo/host/command/stored-kinds";

const HELP = "verdikt help storage keep";

type Limits = InputAt<"insights.previewStoragePolicy">;
type Policy = OutputAt<"insights.storage">["kinds"][number]["policy"];

export class StorageKeepRunner implements CommandRunner<"storage keep"> {
  public async plan(input: RunnerInput<"storage keep">): Promise<CommandPlan> {
    const { shared, at } = input;
    const { insights } = at.host;
    const kind = storedKindOf(input.words.kind, HELP);
    const organization = await at.names.organization(shared.organization);
    const orgId = organization.id;
    const { kinds } = await insights.storage({ orgId, period: "30d" });
    const now = kinds.find((stored) => stored.kind === kind)?.policy ?? null;
    const limits = { orgId, kind, ...this.asked(input.options, now) };
    const { revision, count, bytes } =
      await insights.previewStoragePolicy(limits);
    const erases =
      count === 0
        ? "It erases nothing now."
        : `It erases ${String(count)} now, ${bytesText(bytes)}, for everybody.`;
    const keeps = `Keeps ${keptText(limits)}.`;
    return {
      kind: "do",
      preview: `${keeps} ${erases} Nothing was done.`,
      calls: [
        planned("insights.setStoragePolicy", {
          input: { ...limits, confirmed: true, revision },
          about: {
            title: `${kind} of ${organization.title}`,
            detail: `${keeps} ${erases}`,
          },
        }),
      ],
      after: (answers) => {
        const effectiveAt =
          answers.find((answer) =>
            isAnswerOf("insights.setStoragePolicy", answer),
          )?.output.effectiveAt ?? null;
        const waits =
          effectiveAt === null
            ? ""
            : ` It erases on ${effectiveAt}. Undo: verdikt storage undo ${kind}`;
        return Promise.resolve({
          data: { ...limits, erased: { count, bytes }, effectiveAt },
          text: `Changed what is kept of ${kind}. ${keeps}${waits}`,
        });
      },
    };
  }

  private asked(
    { days, bytes, forever, nothing }: RunnerInput<"storage keep">["options"],
    now: Policy | null,
  ): Omit<Limits, "orgId" | "kind"> {
    const whenFull = now?.whenFull ?? "delete";
    if (forever || nothing) {
      if (days !== null || bytes !== null || (forever && nothing)) {
        throw mistyped(
          "Say one of --forever and --nothing, with no limit.",
          HELP,
        );
      }
      return {
        keep: forever,
        maxAgeDays: null,
        afterArchiveDays: null,
        maxBytes: null,
        whenFull,
      };
    }
    if (days === null && bytes === null) {
      throw mistyped("Say --days, --bytes, --forever or --nothing.", HELP);
    }
    return {
      keep: true,
      maxAgeDays:
        days === null ? (now?.maxAgeDays ?? null) : daysOf(days, HELP),
      afterArchiveDays: now?.afterArchiveDays ?? null,
      whenFull,
      maxBytes: bytes === null ? (now?.maxBytes ?? null) : bytesOf(bytes, HELP),
    };
  }
}
