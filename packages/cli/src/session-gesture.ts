const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  "--ask",
  "--choice",
  "--by",
  "--via",
  "--note",
]);
const SHARED: ReadonlySet<string> = new Set(["--json", "--yes"]);
const TIMEOUT = "--timeout";

function handsOver([noun = "", verb = ""]: readonly string[]): boolean {
  return noun === "output" || (noun === "flow" && verb === "answer");
}

export function gestureOf(argv: readonly string[]): readonly string[] | null {
  if (!handsOver(argv)) {
    return null;
  }
  const kept: string[] = [];
  for (let at = 0; at < argv.length; at += 1) {
    const word = argv[at] ?? "";
    if (VALUE_OPTIONS.has(word)) {
      kept.push(word, ...argv.slice(at + 1, at + 2));
      at += 1;
    } else if (word === TIMEOUT) {
      at += 1;
    } else if (!SHARED.has(word)) {
      kept.push(word);
    }
  }
  return kept;
}
