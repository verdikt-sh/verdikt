import type { VariantChanges } from "@repo/sdk/variant";
import { variantPathOf } from "@repo/sdk/variant-path";
import { FileDiff } from "lucide-react";

import type { useVariantStep } from "~/api/variant.queries";
import { ChangeCounts } from "~/components/change-counts";
import { Button } from "~/components/ui/button";
import { DocumentButtons } from "~/features/task-work/components/document-buttons";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { formatChange, formatCounted, type Noun } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { producedSomething, shownDocumentsOf } from "~/lib/variant-documents";

export type StepRead = ReturnType<typeof useVariantStep>;

type VariantProducedProps = {
  label: string;
  dir: string;
  read: StepRead;
  documentsShown?: boolean;
  saysNothing?: boolean;
};

const SHOWN_DOCUMENTS = 3;

const FILE: Noun = { one: "file", other: "files" };

function ChangesButton({
  label,
  dir,
  changes: { files, added, removed },
}: Pick<VariantProducedProps, "label" | "dir"> & { changes: VariantChanges }) {
  const show = useShowInReader();
  const count = formatCounted(files.length, FILE);
  return (
    <Button
      size="xs"
      variant="outline"
      aria-label={`Changes of ${label}, ${count} ${formatChange(added)} ${formatChange(-removed)}`}
      className="relative"
      onClick={() => {
        show({ path: `${dir}/` });
      }}
    >
      <FileDiff aria-hidden="true" />
      {`${count} `}
      <ChangeCounts added={added} removed={removed} />
    </Button>
  );
}

export function VariantProduced({
  label,
  dir,
  read,
  documentsShown = true,
  saysNothing = true,
}: VariantProducedProps) {
  if (read.failed) {
    return (
      <span className="text-detail-muted">
        {messageOf("READER.VARIANT_NOT_READ", { variant: label }).text}
      </span>
    );
  }
  if (read.data === null) return null;
  const slug = variantPathOf(`${dir}/`)?.slug;
  const changes = read.data.variants.find((one) => one.slug === slug);
  if (changes === undefined || !producedSomething(changes)) {
    return saysNothing && read.data.fromStart ? (
      <span className="text-detail-muted">Changed nothing</span>
    ) : null;
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {changes.files.length > 0 && (
        <ChangesButton label={label} dir={dir} changes={changes} />
      )}
      {documentsShown && (
        <DocumentButtons
          documents={shownDocumentsOf(changes.artifacts)}
          of={label}
          atMost={SHOWN_DOCUMENTS}
        />
      )}
    </span>
  );
}
