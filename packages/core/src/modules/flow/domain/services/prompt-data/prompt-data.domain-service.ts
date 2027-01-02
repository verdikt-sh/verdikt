import { Injectable } from "@nestjs/common";
import {
  DATA_INTRO,
  LAUNCH_TEXT_PLACEHOLDER,
  OUTSIDE_DATA_INTRO,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { FlowSnapshot } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantValues } from "@repo/core/modules/flow/domain/flow/variant.types";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import type {
  OutputData,
  PlayedItem,
  Reference,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";

export interface DataPromptInput {
  line: string;
  data: readonly OutputData[];
  secret?: (one: OutputData) => boolean;
  note?: string | null;
}

export interface WrittenText {
  text: string | null;
  foreach: string | null;
  item: PlayedItem | null;
  variants: VariantValues;
  masked: boolean;
}

export interface TextApart {
  text: string | null;
  shown: string | null;
  data: OutputData[];
}

const LAUNCH_TEXT_KEY = "launch text";

const SHOWN = "…";

const DATA_CLOSE = /<\/output/giu;

export function markerOf({ key }: Pick<OutputData, "key">): string {
  return `[${key}]`;
}

@Injectable()
export class PromptDataDomainService {
  public constructor(private readonly references: FlowReferenceDomainService) {}

  public after({
    line,
    data,
    secret = () => false,
    note = null,
  }: DataPromptInput): string {
    if (data.length === 0) {
      return line;
    }
    const isOutside = data.some(({ step }) => step === null);
    return [
      line,
      "",
      ...(note === null ? [] : [note]),
      isOutside ? OUTSIDE_DATA_INTRO : DATA_INTRO,
      ...data.map((one) => this.blockOf(one, secret(one))),
    ].join("\n");
  }

  private blockOf({ step, key, value }: OutputData, masked: boolean): string {
    const from = step === null ? "" : ` step="${step}"`;
    const shown = masked ? MASK : value.replace(DATA_CLOSE, "<\\/output");
    return `<output${from} key="${key}">\n${shown}\n</output>`;
  }

  public apart(written: WrittenText, snapshot: FlowSnapshot): TextApart {
    const { text } = written;
    if (snapshot.outside === null) {
      return { text, shown: text, data: [] };
    }
    const found = [
      ...this.launchTextIn(written, snapshot),
      ...this.references.referencesOf(text ?? "").flatMap((reference) => {
        const one = this.outsideData(reference, { written, snapshot });
        return one === null ? [] : [{ written: reference.written, one }];
      }),
    ];
    const replaced = (shownAs: (one: OutputData) => string): string | null =>
      found.reduce<string | null>(
        (kept, { written: place, one }) =>
          (kept ?? place).replaceAll(place, () => shownAs(one)),
        text,
      );
    return {
      text: replaced(markerOf),
      shown: replaced(() => SHOWN),
      data: [...new Map(found.map(({ one }) => [one.key, one])).values()],
    };
  }

  private launchTextIn(
    { text, masked }: WrittenText,
    snapshot: FlowSnapshot,
  ): { written: string; one: OutputData }[] {
    const value = masked
      ? this.references.shownArgument(snapshot)
      : snapshot.argument;
    const isRead = text?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? true;
    return snapshot.outside?.launchText === true && isRead && value !== ""
      ? [
          {
            written: LAUNCH_TEXT_PLACEHOLDER,
            one: { step: null, key: LAUNCH_TEXT_KEY, value },
          },
        ]
      : [];
  }

  private outsideData(
    { written: reference, ref }: { written: string; ref: Reference | null },
    {
      written: { foreach, item, masked, variants },
      snapshot: { inputs, outside, steps },
    }: { written: WrittenText; snapshot: FlowSnapshot },
  ): OutputData | null {
    const isItem = ref?.kind === "item";
    const lanes =
      ref?.kind === "variant" && ref.part === "variants" ? ref.step : null;
    const listed =
      lanes === null
        ? foreach
        : (steps.find(({ id }) => id === lanes)?.foreach ?? null);
    const from = isItem || lanes !== null ? listed : reference;
    if (!this.references.readsOutside(from ?? "", outside)) {
      return null;
    }
    const value = this.references.inlined(reference, {
      values: {
        inputs: inputs.map((input) => ({
          ...input,
          secret: masked && input.secret,
        })),
        outputs: {},
        round: 0,
        item,
        variants,
      },
      secret: () => masked,
    });
    if (ref?.kind === "input") {
      return { step: null, key: `inputs.${ref.name}`, value };
    }
    if (lanes !== null) {
      return { step: null, key: `steps.${lanes}.variants`, value };
    }
    const field = isItem ? ref.field : null;
    return {
      step: item?.step ?? "",
      key: field === null ? "item" : `item.${field}`,
      value,
    };
  }
}
