const WORD = /(?:[^\s'"]|'[^']*'|"[^"]*")+/gu;
const QUOTED = /(['"])(.*?)\1/gsu;
const OPTION = /^--([^\s=]+)(?:=([\s\S]*))?$/u;
const INPUT = "input";

function unquoted(word: string): string {
  return word.replaceAll(QUOTED, "$2");
}

export function inputsInText(
  text: string,
  names: readonly string[],
): string[] | null {
  const words = [...text.matchAll(WORD)].map(([word]) => unquoted(word));
  const isInput = (word: string): boolean => {
    const [, name = ""] = OPTION.exec(word) ?? [];
    return name === INPUT || names.includes(name);
  };
  if (!isInput(words[0] ?? "")) {
    return null;
  }
  const inputs: string[] = [];
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] ?? "";
    if (!isInput(word)) {
      continue;
    }
    const [, name = "", inline = null] = OPTION.exec(word) ?? [];
    const next = words[at + 1] ?? "<value>";
    const value = inline ?? next;
    at += inline === null ? 1 : 0;
    inputs.push(name === INPUT ? value : `${name}=${value}`);
  }
  return inputs;
}
