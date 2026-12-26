import type { Document, TaskRun } from "@repo/sdk";
import {
  playedRunIn,
  RUN_DOCUMENTS,
  runNumberOf,
} from "@repo/sdk/variant-path";

import {
  type DocumentFiles,
  type Filed,
  filesByName,
  type Place,
  placesOf,
  samePrint,
  type VersionOrigin,
  type Written,
} from "~/lib/document-files";
import { formatCounted, type Noun } from "~/lib/format";
import type { VariantColour } from "~/lib/variant-colour";

type VersionFiles = {
  path: string;
  files: readonly string[];
  document: Document;
  origins: readonly VersionOrigin[];
  inWorktree: boolean;
  openComments: number;
};

export type DocumentVersion = VersionFiles & {
  label: string;
  colour: VariantColour | null;
};

export type VersionedDocument = {
  name: string;
  front: DocumentVersion;
  versions: readonly DocumentVersion[];
};

export type DocumentsRead = {
  documents: readonly Document[];
  variantDocuments: readonly Document[];
  runs: readonly TaskRun[];
  openComments: ReadonlyMap<string, number>;
};

type Counted = {
  places: ReadonlyMap<string, Place>;
  openComments: ReadonlyMap<string, number>;
};

const COMMENT: Noun = { one: "comment", other: "comments" };

const LISTED = new Intl.ListFormat("en-GB", { type: "conjunction" });

const RANGE_FROM = 3;

const CURRENT = "Current";

const NOTES = { kept: "kept", "not-kept": "not kept" } as const;

export function countOver(
  paths: readonly string[],
  counts: ReadonlyMap<string, number>,
): number {
  return paths.reduce((total, path) => total + (counts.get(path) ?? 0), 0);
}

function runsLabel(runs: readonly number[]): string {
  const [first = 1] = runs;
  const last = runs.at(-1) ?? first;
  if (runs.length === 1) return `Run ${String(first)}`;
  return runs.length >= RANGE_FROM && last - first === runs.length - 1
    ? `Runs ${String(first)} to ${String(last)}`
    : `Runs ${LISTED.format(runs.map(String))}`;
}

function labelOf(origins: readonly VersionOrigin[]): string {
  if (origins.length === 0) return CURRENT;
  const runs = [...new Set(origins.map(({ run }) => run))].toSorted(
    (left, right) => left - right,
  );
  const labels = [
    ...new Set(origins.flatMap(({ label }) => (label === null ? [] : [label]))),
  ];
  return labels.length === 0 || (runs.length > 1 && labels.length > 1)
    ? runsLabel(runs)
    : `${runsLabel(runs)} · ${labels.join(", ")}`;
}

function keptOf(origins: readonly VersionOrigin[]): VersionOrigin["kept"] {
  if (origins.some(({ kept }) => kept === "kept")) return "kept";
  return origins.length > 0 && origins.every(({ kept }) => kept === "not-kept")
    ? "not-kept"
    : null;
}

export function versionNoteOf({
  inWorktree,
  origins,
  openComments,
}: VersionFiles): string | null {
  const kept = keptOf(origins);
  const parts = [
    inWorktree ? "in the worktree" : null,
    kept === null ? null : NOTES[kept],
    openComments === 0 ? null : formatCounted(openComments, COMMENT),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

export function isDeletable({ document, origins }: VersionFiles): boolean {
  return !document.initialPrompt && origins.every(({ settled }) => settled);
}

function versionOf(files: VersionFiles): DocumentVersion {
  const colours = new Set(files.origins.map(({ colour }) => colour));
  const [colour = null] = colours;
  return {
    ...files,
    label: labelOf(files.origins),
    colour: colours.size === 1 ? colour : null,
  };
}

function originalOf(
  { document, key, legacy, slug }: Filed,
  written: readonly Written[],
): Written | null {
  if (slug === RUN_DOCUMENTS) {
    const ofRun = written.filter(({ place }) => place.key === key);
    return originalInWorktree(document, ofRun);
  }
  const ofVariant = written.filter(({ place }) => place.slug === slug);
  const ofRun = ofVariant.filter(({ place }) => place.key === key);
  const same = [...ofRun, ...(legacy ? ofVariant : [])].find((one) =>
    samePrint(one.document, document),
  );
  return same ?? ofRun[0] ?? null;
}

function restartLabelOf(key: string): string | null {
  const restart = playedRunIn(key)?.beforeRestart ?? null;
  return restart === null ? null : `before restart ${String(restart)}`;
}

function filedOrigin(
  { key, slug }: Filed,
  places: ReadonlyMap<string, Place>,
): VersionOrigin {
  const place = [...places.values()].find(
    (one) => one.key === key && one.slug === slug,
  );
  return (
    place?.origin ?? {
      run: runNumberOf(key),
      label: slug === RUN_DOCUMENTS ? restartLabelOf(key) : slug,
      rank: 0,
      colour: null,
      kept: null,
      settled: true,
    }
  );
}

function originalInWorktree(
  top: Document,
  written: readonly Written[],
): Written | null {
  const kept = written.filter(({ place }) => place.origin.kept === "kept");
  return (
    kept.findLast(({ document }) => samePrint(document, top)) ??
    kept.at(-1) ??
    written.findLast(({ document }) => samePrint(document, top)) ??
    null
  );
}

function versionFilesOf(
  { top, filed, written }: DocumentFiles,
  { places, openComments }: Counted,
): VersionFiles[] {
  const alone = new Set(written);
  const unclaimed = new Set(written);
  const holding = (
    document: Document,
    { original, inWorktree }: { original: Written | null; inWorktree: boolean },
  ) => {
    const files = [document.path];
    if (original !== null) {
      unclaimed.delete(original);
      if (
        samePrint(original.document, document) &&
        countOver([original.document.path], openComments) === 0
      ) {
        alone.delete(original);
        files.push(original.document.path);
      }
    }
    return {
      path: document.path,
      files,
      document,
      inWorktree,
      openComments: countOver(files, openComments),
    };
  };
  const filedVersions = filed.map((one) => {
    const original = originalOf(one, [...unclaimed]);
    return {
      ...holding(one.document, { original, inWorktree: false }),
      origins: [original?.place.origin ?? filedOrigin(one, places)],
    };
  });
  const original =
    top === null ? null : originalInWorktree(top, [...unclaimed]);
  const current =
    top === null
      ? []
      : [
          {
            ...holding(top, { original, inWorktree: true }),
            origins: original === null ? [] : [original.place.origin],
          },
        ];
  return [
    ...current,
    ...filedVersions,
    ...[...alone].map(({ document, place }) => ({
      ...holding(document, { original: null, inWorktree: false }),
      origins: [place.origin],
    })),
  ];
}

function byOrigin(left: VersionFiles, right: VersionFiles): number {
  const [one] = left.origins;
  const [other] = right.origins;
  return (
    Number(right.inWorktree) - Number(left.inWorktree) ||
    (other?.run ?? 0) - (one?.run ?? 0) ||
    Number(other?.kept === "kept") - Number(one?.kept === "kept") ||
    (one?.rank ?? 0) - (other?.rank ?? 0)
  );
}

function sameContentAsOne(versions: readonly VersionFiles[]): VersionFiles[] {
  const groups = Map.groupBy(versions, ({ path, document, openComments }) =>
    openComments > 0 || document.fingerprint === null
      ? path
      : document.fingerprint,
  );
  return [...groups.values()].flatMap(([first, ...others]) =>
    first === undefined
      ? []
      : [
          {
            ...first,
            files: [first, ...others].flatMap(({ files }) => files),
            origins: [first, ...others].flatMap(({ origins }) => origins),
          },
        ],
  );
}

function leftByAChoice({ written }: DocumentFiles): ReadonlySet<string> {
  return new Set(
    written
      .filter(({ place }) => place.origin.kept !== null)
      .map(({ document }) => document.path),
  );
}

function rowOf(files: DocumentFiles, counted: Counted): VersionedDocument[] {
  const left = leftByAChoice(files);
  const versions = sameContentAsOne(
    versionFilesOf(files, counted).toSorted(byOrigin),
  )
    .filter(
      (version) =>
        version.openComments > 0 ||
        version.files.some((path) => !left.has(path)),
    )
    .map(versionOf);
  const [front] = versions;
  if (front === undefined) return [];
  return [
    {
      name: files.name,
      front,
      versions,
    },
  ];
}

function byTime(left: VersionedDocument, right: VersionedDocument): number {
  return (
    Date.parse(right.front.document.modifiedAt) -
      Date.parse(left.front.document.modifiedAt) ||
    left.name.localeCompare(right.name)
  );
}

export function versionedDocumentsOf({
  documents,
  variantDocuments,
  runs,
  openComments,
}: DocumentsRead): VersionedDocument[] {
  const places = placesOf(runs);
  return filesByName({ documents, variantDocuments, places })
    .flatMap((files) => rowOf(files, { places, openComments }))
    .toSorted(byTime);
}

export function shownTitleOf({ name, front }: VersionedDocument): string {
  const { document } = front;
  return document.title === document.name ? name : document.title;
}

export function hasSeveralVersions(
  document: VersionedDocument | null,
): document is VersionedDocument {
  return document !== null && document.versions.length > 1;
}

export function filesOf({ versions }: VersionedDocument): readonly string[] {
  return versions.flatMap(({ files }) => files);
}

export function versionAt(
  documents: readonly VersionedDocument[],
  path: string,
): { document: VersionedDocument; version: DocumentVersion } | null {
  for (const document of documents) {
    const version = document.versions.find(({ files }) => files.includes(path));
    if (version !== undefined) return { document, version };
  }
  return null;
}
