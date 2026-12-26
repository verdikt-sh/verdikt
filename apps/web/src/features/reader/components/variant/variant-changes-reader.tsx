import type { VariantChangedFile, VariantChanges } from "@repo/sdk/variant";
import { variantPathOf, withVariant } from "@repo/sdk/variant-path";
import { ChevronDown, ChevronUp } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
  useStepVariants,
  useVariantFileDiff,
  useVariantStep,
} from "~/api/variant.queries";
import { ChangeCounts } from "~/components/change-counts";
import { Button } from "~/components/ui/button";
import { FileKindIcon } from "~/components/ui/document-thumbnail";
import { VariantDot } from "~/components/variant-dot";
import { VirtualList } from "~/components/virtual-list";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import { VariantFileDiff } from "~/features/reader/components/variant/variant-file-diff";
import {
  type StepVariant,
  stepVariantsOf,
} from "~/features/reader/lib/variant-path";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { formatBytes, formatCount } from "~/lib/format";
import { iconKindOf } from "~/lib/icon-kind";
import { messageOf } from "~/lib/messages";
import { producedSomething, shownDocumentsOf } from "~/lib/variant-documents";

type VariantChangesReaderProps = {
  taskId: string;
  path: string;
  onSwap: (from: string, to: string) => void;
};

const FILE_ROW_HEIGHT = 28;

function chipOf(variant: StepVariant): string {
  return variant.rank === null
    ? variant.label
    : `#${formatCount(variant.rank)} ${variant.label}`;
}

function VariantChips({
  path,
  variants,
  onSwap,
}: {
  path: string;
  variants: readonly StepVariant[];
  onSwap: (from: string, to: string) => void;
}) {
  const shown = variantPathOf(path)?.slug ?? null;
  return (
    <div
      role="group"
      aria-label="Variants"
      className="flex min-w-0 flex-wrap items-center gap-1"
    >
      {variants.map((variant) => (
        <Button
          key={variant.slug}
          variant="ghost-toggle"
          size="chip"
          aria-pressed={variant.slug === shown}
          onClick={() => {
            const to = withVariant(path, variant.slug);
            if (to !== null && to !== path) onSwap(path, to);
          }}
        >
          <VariantDot colour={variant.colour} />
          {chipOf(variant)}
        </Button>
      ))}
    </div>
  );
}

function SectionHeading({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <p className="flex items-baseline gap-2 px-4 pb-1">
      <span className="text-label">
        {`${title} `}
        <span className="tabular-nums">{formatCount(count)}</span>
      </span>
      <span className="text-detail-muted">{children}</span>
    </p>
  );
}

function ArtifactList({
  changes,
  label,
}: {
  changes: VariantChanges;
  label: string;
}) {
  const show = useShowInReader();
  if (changes.artifacts.length === 0) return null;
  const labels = new Map(
    shownDocumentsOf(changes.artifacts).map(({ path, label: name }) => [
      path,
      name,
    ]),
  );
  return (
    <section aria-label="Artifacts" className="flex flex-col">
      <SectionHeading title="Artifacts" count={changes.artifacts.length}>
        {`of ${label}, open as documents`}
      </SectionHeading>
      {changes.artifacts.map((artifact) => (
        <Button
          key={artifact.path}
          variant="file-band"
          size="file-band"
          onClick={() => {
            show({ path: artifact.path });
          }}
        >
          <FileKindIcon
            kind={iconKindOf(artifact.path)}
            tone="current"
            className="size-3.5 shrink-0"
          />
          <span className="truncate">
            {labels.get(artifact.path) ?? artifact.name}
          </span>
          <span className="ml-auto shrink-0 text-detail-muted tabular-nums">
            {formatBytes(artifact.bytes)}
          </span>
        </Button>
      ))}
    </section>
  );
}

function fileKey(file: VariantChangedFile): string {
  return file.path;
}

function fileRowHeight(): number {
  return FILE_ROW_HEIGHT;
}

function ChangedFileRow({
  file,
  selected,
  onSelect,
  onFocus,
}: {
  file: VariantChangedFile;
  selected: boolean;
  onSelect: () => void;
  onFocus: () => void;
}) {
  return (
    <Button
      variant="file-band"
      size="file-band"
      aria-pressed={selected}
      onClick={onSelect}
      onFocus={onFocus}
    >
      <span className="w-3 shrink-0 font-mono text-detail-muted">
        {file.change}
      </span>
      <span className="truncate font-mono">{file.path}</span>
      {file.added === null || file.removed === null ? (
        <span className="ml-auto shrink-0 text-detail-muted">binary</span>
      ) : (
        <ChangeCounts
          added={file.added}
          removed={file.removed}
          className="ml-auto"
        />
      )}
    </Button>
  );
}

function ShownFile({
  path,
  at,
  count,
  onMove,
}: {
  path: string;
  at: number;
  count: number;
  onMove: (to: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Shown file"
      className="flex min-w-0 items-center gap-2"
    >
      <span className="truncate font-mono text-item">{path}</span>
      <span className="shrink-0 text-detail-muted tabular-nums">
        {`${formatCount(at + 1)} of ${formatCount(count)}`}
      </span>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label="Previous file"
        disabled={at === 0}
        onClick={() => {
          onMove(at - 1);
        }}
      >
        <ChevronUp aria-hidden="true" />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label="Next file"
        disabled={at === count - 1}
        onClick={() => {
          onMove(at + 1);
        }}
      >
        <ChevronDown aria-hidden="true" />
      </Button>
    </div>
  );
}

function ChangedFiles({
  taskId,
  dir,
  changes,
  scrollParent,
}: {
  taskId: string;
  dir: string;
  changes: VariantChanges;
  scrollParent: HTMLElement | null;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const found = changes.files.findIndex((file) => file.path === picked);
  const at = found === -1 ? 0 : found;
  const selected = changes.files[at] ?? null;
  const diff = useVariantFileDiff(
    selected === null ? null : { taskId, dir, path: selected.path },
  );
  if (selected === null) return null;
  return (
    <>
      <section aria-label="Changed files" className="flex flex-col">
        <SectionHeading title="Changed files" count={changes.files.length}>
          {"since the start · "}
          <ChangeCounts added={changes.added} removed={changes.removed} />
        </SectionHeading>
        <VirtualList
          scrollParent={scrollParent}
          rows={changes.files}
          rowKey={fileKey}
          rowHeight={fileRowHeight}
          keepMounted={
            focused === null ? [selected.path] : [selected.path, focused]
          }
          keepVisible={null}
          renderRow={(file) => (
            <ChangedFileRow
              file={file}
              selected={file === selected}
              onSelect={() => {
                setPicked(file.path);
              }}
              onFocus={() => {
                setFocused(file.path);
              }}
            />
          )}
        />
      </section>
      <div className="flex min-h-0 flex-1 flex-col px-4">
        <VariantFileDiff
          path={selected.path}
          diff={diff.data}
          binary={selected.added === null}
          heading={
            <ShownFile
              path={selected.path}
              at={at}
              count={changes.files.length}
              onMove={(to) => {
                setPicked(changes.files[to]?.path ?? null);
              }}
            />
          }
        />
      </div>
    </>
  );
}

export function VariantChangesReader({
  taskId,
  path,
  onSwap,
}: VariantChangesReaderProps) {
  const place = variantPathOf(path);
  const read = useVariantStep(
    place === null ? null : { taskId, step: place.step },
  );
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const variants = stepVariantsOf(path, useStepVariants(taskId));
  const slug = place?.slug ?? path;
  const label =
    variants.find((variant) => variant.slug === slug)?.label ?? slug;
  if (read.failed) {
    return (
      <p className="px-4 py-3 text-row-muted">
        {messageOf("READER.VARIANT_NOT_READ", { variant: label }).text}
      </p>
    );
  }
  if (read.loading) return <div className="min-h-0 flex-1" />;
  const produced = (read.data?.variants ?? []).filter(producedSomething);
  const changes = produced.find((one) => one.slug === slug);
  const offered = variants.filter((variant) =>
    produced.some((one) => one.slug === variant.slug),
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {offered.length > 0 && (
        <div className="flex min-h-header-row shrink-0 items-center gap-2 border-b py-1 pr-2 pl-4">
          <VariantChips path={path} variants={offered} onSwap={onSwap} />
        </div>
      )}
      {changes === undefined ? (
        <FileNotShown name={label} why="READER.VARIANT_GONE" />
      ) : (
        <div
          ref={setScroll}
          data-testid="variant-scroll"
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto py-4"
        >
          <ArtifactList changes={changes} label={label} />
          <ChangedFiles
            taskId={taskId}
            dir={path}
            changes={changes}
            scrollParent={scroll}
          />
        </div>
      )}
    </div>
  );
}
