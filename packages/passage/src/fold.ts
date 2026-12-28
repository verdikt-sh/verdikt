type Held<Source> = { character: string; source: Source };

type At<Source> = { source: Source; kept: boolean };

type FoldMode<Source> = {
  unit: boolean;
  emit?: (character: string, source: Source | null) => void;
};

export type TextFold<Source> = {
  push: (character: string, at: At<Source>) => void;
  split: () => void;
  text: () => string;
};

const WHITESPACE = /\s/;

export function textFold<Source>({
  unit,
  emit,
}: FoldMode<Source>): TextFold<Source> {
  let text = "";
  let last = "";
  let broken = false;
  let pending: Held<Source>[] = [];

  const out = (character: string, source: Source | null) => {
    text += character;
    last = character;
    emit?.(character, source);
  };

  const breakIfSplit = () => {
    if (broken && text !== "" && last !== "\n") out("\n", null);
    broken = false;
  };

  const pushLine = (character: string, { source, kept }: At<Source>) => {
    breakIfSplit();
    if (kept || !WHITESPACE.test(character)) {
      out(character, source);
    } else if (text !== "" && !WHITESPACE.test(last)) {
      out(" ", source);
    }
  };

  const pushUnit = (character: string, { source, kept }: At<Source>) => {
    if (WHITESPACE.test(character)) {
      if (kept) {
        pending.push({ character, source });
      } else if (
        text !== "" &&
        !broken &&
        pending.length === 0 &&
        !WHITESPACE.test(last)
      ) {
        pending.push({ character: " ", source });
      }
      return;
    }
    breakIfSplit();
    for (const held of pending) out(held.character, held.source);
    pending = [];
    out(character, source);
  };

  return {
    push: (character, at) => {
      if (unit) pushUnit(character, at);
      else pushLine(character, at);
    },
    split: () => {
      broken = true;
      if (unit) pending = [];
    },
    text: () => text,
  };
}
