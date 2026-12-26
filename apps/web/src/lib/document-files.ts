import type { Document, TaskRun } from "@repo/sdk";
import {
  FIRST_RUN,
  filedDocumentIn,
  variantDirIn,
  variantDirOf,
  variantPathOf,
  withoutNumber,
} from "@repo/sdk/variant-path";

import { fileInFolder } from "~/lib/document-name";
import { isOver } from "~/lib/run-control";
import { type VariantColour, variantColourOf } from "~/lib/variant-colour";

export type VersionOrigin = {
  run: number;
  label: string | null;
  rank: number;
  colour: VariantColour | null;
  kept: "kept" | "not-kept" | null;
  settled: boolean;
};

export type Place = {
  key: string;
  slug: string;
  origin: VersionOrigin;
};

export type Written = { document: Document; place: Place };

export type Filed = {
  document: Document;
  key: string;
  legacy: boolean;
  slug: string;
};

export type DocumentFiles = {
  name: string;
  top: Document | null;
  filed: readonly Filed[];
  written: readonly Written[];
};

export function runNumberOf(key: string): number {
  return Number.parseInt(key.slice(1), 10) || 1;
}

export function placesOf(runs: readonly TaskRun[]): ReadonlyMap<string, Place> {
  const places = new Map<string, Place>();
  for (const { status, steps } of runs) {
    const played = steps.flatMap((step) => [step, ...(step.sub?.steps ?? [])]);
    for (const variant of played.flatMap(({ variants }) => variants ?? [])) {
      const dir = variant.dir === null ? null : variantDirIn(variant.dir);
      if (dir === null) continue;
      const { label, rank, kept } = variant;
      places.set(variantDirOf(dir), {
        key: dir.key,
        slug: dir.slug,
        origin: {
          run: runNumberOf(dir.key),
          label,
          rank,
          colour: variantColourOf(rank),
          kept,
          settled: kept !== null || isOver(status),
        },
      });
    }
  }
  return places;
}

export function samePrint(one: Document, other: Document): boolean {
  return one.fingerprint !== null && one.fingerprint === other.fingerprint;
}

function writtenAmong(
  documents: readonly Document[],
  places: ReadonlyMap<string, Place>,
): Written[] {
  return documents.flatMap((document) => {
    const path = variantPathOf(document.path);
    const place = path === null ? undefined : places.get(variantDirOf(path));
    return place === undefined ? [] : [{ document, place }];
  });
}

function filedAmong(documents: readonly Document[]): Filed[] {
  return documents.flatMap((document) => {
    const filed = filedDocumentIn(document.name);
    return filed === null
      ? []
      : [
          {
            document,
            key: filed.key ?? FIRST_RUN,
            legacy: filed.key === null,
            slug: filed.slug,
          },
        ];
  });
}

function rowNameOf(
  { document, place }: Written,
  tops: ReadonlyMap<string, Document>,
): string {
  const { name } = document;
  const top = tops.get(name);
  const isTop = top !== undefined && samePrint(top, document);
  if (place.origin.kept !== "kept" || isTop) return name;
  const numbered = [...tops.values()].find(
    (other) => withoutNumber(other.name) === name && samePrint(other, document),
  );
  return numbered?.name ?? name;
}

function filedNameOf(
  { document, key, slug }: Filed,
  written: readonly Written[],
): string {
  const file = fileInFolder(document.name);
  const name = withoutNumber(file);
  const isNumberedCopy =
    name !== file &&
    written.some(
      (one) =>
        one.place.key === key &&
        one.place.slug === slug &&
        one.document.name === name &&
        samePrint(one.document, document),
    );
  return isNumberedCopy ? name : file;
}

export function filesByName({
  documents,
  variantDocuments,
  places,
}: {
  documents: readonly Document[];
  variantDocuments: readonly Document[];
  places: ReadonlyMap<string, Place>;
}): DocumentFiles[] {
  const topsByName = Map.groupBy(
    documents.filter(({ name }) => filedDocumentIn(name) === null),
    ({ name }) => name,
  );
  const tops = new Map(
    [...topsByName].flatMap(([name, [first]]) =>
      first === undefined ? [] : [[name, first] as const],
    ),
  );
  const inVariants = writtenAmong(variantDocuments, places);
  const filed = Map.groupBy(filedAmong(documents), (one) =>
    filedNameOf(one, inVariants),
  );
  const written = Map.groupBy(inVariants, (one) => rowNameOf(one, tops));
  const names = new Set([...tops.keys(), ...filed.keys(), ...written.keys()]);
  return [...names].flatMap((name) => [
    {
      name,
      top: tops.get(name) ?? null,
      filed: filed.get(name) ?? [],
      written: written.get(name) ?? [],
    },
    ...(topsByName.get(name) ?? [])
      .slice(1)
      .map((top) => ({ name, top, filed: [], written: [] })),
  ]);
}
