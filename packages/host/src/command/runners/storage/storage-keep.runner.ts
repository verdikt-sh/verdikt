import { bytesOf, bytesText, daysOf } from "@repo/host/command/amounts";
import {
  type CommandPlan,
  type CommandRunner,
  type InputAt,
  type OutputAt,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";

const KINDS = [
  "conversations",
  "documents",
  "comments",
  "frictions",
  "skill-uses",
  "load",
] as const;
const HELP = "verdikt help storage keep";

type Limits = InputAt<"insights.previewStoragePolicy">;
type Policy = OutputAt<"insights.storage">["kinds"][number]["policy"];

function limitText({ keep, maxAgeDays, maxBytes }: Limits): string {
  if (!keep) {
    return "nothing";
  }
  const limits = [
    ...(maxAgeDays === null ? [] : [`${String(maxAgeDays)} days`]),
    ...(maxBytes === null ? [] : [`${bytesText(maxBytes)} at most`]),
  ];
  return limits.length === 0 ? "everything, forever" : limits.join(", ");
}

export class StorageKeepRunner implements CommandRunner<"storage keep"> {
  public async plan(input: RunnerInput<"storage keep">): Promise<CommandPlan> {
    const { shared, at } = input;
    const { insights } = at.host;
    const kind = this.kindOf(input.words.kind);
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
    const keeps = `Keeps ${limitText(limits)}.`;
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
      after: () =>
        Promise.resolve({
          data: { ...limits, erased: { count, bytes } },
          text: `Changed what is kept of ${kind}. ${keeps}`,
        }),
    };
  }

  private kindOf(word: string): (typeof KINDS)[number] {
    const found = KINDS.find((kind) => kind === word);
    if (found === undefined) {
      throw mistyped(`The server stores: ${KINDS.join(", ")}.`, HELP);
    }
    return found;
  }

  private asked(
    { days, bytes, forever, nothing }: RunnerInput<"storage keep">["options"],
    now: Policy | null,
  ): Pick<Limits, "keep" | "maxAgeDays" | "maxBytes"> {
    if (forever || nothing) {
      if (days !== null || bytes !== null || (forever && nothing)) {
        throw mistyped(
          "Say one of --forever and --nothing, with no limit.",
          HELP,
        );
      }
      return { keep: forever, maxAgeDays: null, maxBytes: null };
    }
    if (days === null && bytes === null) {
      throw mistyped("Say --days, --bytes, --forever or --nothing.", HELP);
    }
    return {
      keep: true,
      maxAgeDays:
        days === null ? (now?.maxAgeDays ?? null) : daysOf(days, HELP),
      maxBytes: bytes === null ? (now?.maxBytes ?? null) : bytesOf(bytes, HELP),
    };
  }
}
