import { mistyped, notFound } from "@repo/host/command/command-refusal";

export interface NamedObjectOptions {
  readonly also?: readonly string[];
  readonly said?: string;
}

export interface NamedObject extends NamedObjectOptions {
  readonly id: string;
  readonly title: string;
}

const SHORTEST_ID = 4;
const LISTED = 10;

function endOf(id: string, length: number): string {
  return id.slice(-length);
}

export function shortIdOf(id: string, among: readonly string[] = []): string {
  if (!/^[0-9a-f-]{36}$/u.test(id)) {
    return id;
  }
  const others = among.filter((other) => other !== id);
  let length = SHORTEST_ID;
  while (
    length < id.length &&
    others.some((other) => endOf(other, length) === endOf(id, length))
  ) {
    length += 1;
  }
  return endOf(id, length);
}

function wordFor({ id, said }: NamedObject, among: readonly string[]): string {
  return said ?? shortIdOf(id, among);
}

function matching<Named extends NamedObject>(
  word: string,
  objects: readonly Named[],
): readonly Named[] {
  const exact = objects.filter(({ id }) => id === word);
  if (exact.length > 0) {
    return exact;
  }
  const lower = word.toLowerCase();
  const ways: ((object: Named) => boolean)[] = [
    ({ id }) => word.length >= SHORTEST_ID && id.endsWith(lower),
    ({ title, also = [] }) => title === word || also.includes(word),
    ({ title, also = [] }) =>
      title.toLowerCase() === lower ||
      also.some((name) => name.toLowerCase() === lower),
  ];
  const found = new Set(objects.filter((object) => ways[0]?.(object) === true));
  for (const object of objects.filter((one) => ways[1]?.(one) === true)) {
    found.add(object);
  }
  return found.size > 0
    ? [...found]
    : objects.filter((object) => ways[2]?.(object) === true);
}

export interface NamedAmong<Named extends NamedObject> {
  readonly kind: string;
  readonly objects: readonly Named[];
  readonly list: string;
}

function listed(object: NamedObject, among: readonly string[]): string {
  const word = wordFor(object, among);
  return word === object.title ? `  ${word}` : `  ${word}  ${object.title}`;
}

function closeTo<Named extends NamedObject>(
  word: string,
  { kind, objects }: NamedAmong<Named>,
): readonly string[] {
  const lower = word.trim().toLowerCase();
  const close = objects.filter(
    ({ title }) => lower !== "" && title.toLowerCase().includes(lower),
  );
  if (close.length === 0) {
    return [];
  }
  const ids = close.map(({ id }) => id);
  return [
    close.length === 1 ? `This ${kind} is close:` : `These ${kind}s are close:`,
    ...close.slice(0, LISTED).map((object) => listed(object, ids)),
  ];
}

export function objectNamed<Named extends NamedObject>(
  word: string,
  among: NamedAmong<Named>,
): Named {
  const found = objectNamedOrNull(word, among);
  if (found === null) {
    throw notFound(
      [`No ${among.kind} is named "${word}".`, ...closeTo(word, among)].join(
        "\n",
      ),
      among.list,
    );
  }
  return found;
}

export function objectNamedOrNull<Named extends NamedObject>(
  word: string,
  { kind, objects, list }: NamedAmong<Named>,
): Named | null {
  const found = matching(word, objects);
  const [first] = found;
  if (first === undefined) {
    return null;
  }
  if (found.length > 1) {
    const ids = found.map(({ id }) => id);
    const lines = found.slice(0, LISTED).map((object) => listed(object, ids));
    throw mistyped(
      [`"${word}" names several ${kind}s:`, ...lines].join("\n"),
      list,
    );
  }
  return first;
}
