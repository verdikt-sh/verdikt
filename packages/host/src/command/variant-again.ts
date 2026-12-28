import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import type { AbAgain, AbAgainView } from "@repo/sdk";

export interface VariantsAsked {
  readonly from: string | null;
  readonly goal: string | null;
  readonly variant: readonly string[];
  readonly without: readonly string[];
}

const HELP = "verdikt help run again";

export function asksVariants({
  from,
  goal,
  variant,
  without,
}: VariantsAsked): boolean {
  return (
    from !== null || goal !== null || variant.length > 0 || without.length > 0
  );
}

function valueSaid(value: AbAgain["variants"][number]["value"]): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function isNamed(
  { value, label }: AbAgainView["variants"][number],
  word: string,
): boolean {
  return label === word || valueSaid(value) === word;
}

export function variantsSaid({ starts, variants }: AbAgainView): string {
  return [
    `Variants: ${variants.map(({ label, ran }) => (ran ? label : `${label} (never finished)`)).join(", ")}. Choose with --variant and --without.`,
    `It can start from: ${starts.join(", ")}. Choose with --from.`,
  ].join("\n");
}

export function variantsAgain(
  view: AbAgainView | null,
  asked: VariantsAsked,
): AbAgain {
  if (view === null) {
    throw new CommandRefusal({
      code: "COMMAND.NO_VARIANTS",
      message:
        "Only variants that come from an input are chosen here. Those written in the flow change with it.",
      help: "verdikt help flow change",
    });
  }
  const { starts, variants, goal } = view;
  const from = asked.from ?? starts[0] ?? "";
  if (!starts.includes(from)) {
    throw mistyped(
      `It cannot start from "${from}". It can from: ${starts.join(", ")}.`,
      HELP,
    );
  }
  const unknown = asked.without.find(
    (word) => !variants.some((variant) => isNamed(variant, word)),
  );
  if (unknown !== undefined) {
    throw mistyped(
      `The run has no variant "${unknown}". It has: ${variants.map(({ label }) => label).join(", ")}.`,
      HELP,
    );
  }
  const known = variants.filter(
    (variant) => !asked.without.some((word) => isNamed(variant, word)),
  );
  const added = asked.variant.filter(
    (word) => !variants.some((variant) => isNamed(variant, word)),
  );
  const chosen = [
    ...known.map((variant) => ({
      value: variant.value,
      checked:
        asked.variant.length === 0 ||
        asked.variant.some((word) => isNamed(variant, word)),
    })),
    ...added.map((value) => ({ value, checked: true })),
  ];
  if (!chosen.some(({ checked }) => checked)) {
    throw mistyped("Leave at least one variant to play.", HELP);
  }
  return { from, goal: asked.goal ?? goal, variants: chosen };
}
