const ENTITY = /&(?:#x(?<hex>[0-9a-f]+)|#(?<decimal>\d+)|(?<name>\w+));/giu;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const LIST_ROOT = /<ListBucketResult[\s>]/u;

const ERROR_ROOT = /<Error[\s>]/u;

const LISTED_KEY =
  /<Contents>(?:(?!<\/Contents>).)*?<Key>(?<key>[^<]*)<\/Key>/gsu;

const NEXT_PAGE =
  /<NextContinuationToken>(?<token>[^<]*)<\/NextContinuationToken>/u;

const TRUNCATED = /<IsTruncated>\s*true\s*<\/IsTruncated>/u;

const CODE = /<Code>(?<text>[^<]*)<\/Code>/u;

const MESSAGE = /<Message>(?<text>[^<]*)<\/Message>/u;

export interface S3ListPage {
  keys: string[];
  nextPage: string | null;
}

export interface S3Error {
  code: string | null;
  message: string | null;
}

function decoded(text: string): string {
  return text.replaceAll(ENTITY, (entity: string, ...matched: unknown[]) => {
    const [hex, decimal, name] = matched;
    if (typeof hex === "string") {
      return String.fromCodePoint(Number.parseInt(hex, 16));
    }
    if (typeof decimal === "string") {
      return String.fromCodePoint(Number(decimal));
    }
    return NAMED_ENTITIES[String(name)] ?? entity;
  });
}

function textIn(xml: string, field: RegExp): string | null {
  const text = field.exec(xml)?.groups?.text ?? null;
  return text === null || text.trim() === "" ? null : decoded(text).trim();
}

export function listPageIn(xml: string): S3ListPage | null {
  if (!LIST_ROOT.test(xml)) {
    return null;
  }
  const token = NEXT_PAGE.exec(xml)?.groups?.token ?? "";
  if (TRUNCATED.test(xml) && token === "") {
    return null;
  }
  return {
    keys: [...xml.matchAll(LISTED_KEY)].map((match) =>
      decoded(match.groups?.key ?? ""),
    ),
    nextPage: token === "" ? null : decoded(token),
  };
}

export function errorIn(xml: string): S3Error | null {
  return ERROR_ROOT.test(xml)
    ? { code: textIn(xml, CODE), message: textIn(xml, MESSAGE) }
    : null;
}
