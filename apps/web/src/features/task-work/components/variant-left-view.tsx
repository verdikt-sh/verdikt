import { FileText } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { VariantDot } from "~/components/variant-dot";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import type { VariantColour } from "~/lib/variant-colour";

type VariantDocument = { name: string; path: string };

export type VariantLeftViewProps = {
  label: string;
  kept: string;
  colour: VariantColour | null;
  documents: readonly VariantDocument[];
  changes: ReactNode;
};

function Artifacts({ documents }: { documents: readonly VariantDocument[] }) {
  const show = useShowInReader();
  if (documents.length === 0) {
    return (
      <p className="border-t px-4 py-3 text-detail-muted">
        {messageOf("FLOW_STEP.VARIANT_NO_DOCUMENTS").text}
      </p>
    );
  }
  const heading = `Artifacts · ${formatCount(documents.length)}`;
  return (
    <section>
      <div className="border-t px-4 py-3 text-item font-medium">{heading}</div>
      <ul aria-label={heading}>
        {documents.map((document) => (
          <li key={document.path} className="border-t py-2">
            <Button
              variant="file-band"
              size="file-band"
              onClick={() => {
                show({ path: document.path });
              }}
            >
              <FileText
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="min-w-0 flex-1 truncate font-mono">
                {document.name}
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function VariantLeftView({
  label,
  kept,
  colour,
  documents,
  changes,
}: VariantLeftViewProps) {
  return (
    <div className="mx-auto w-full max-w-2xl p-6">
      <Card size="list">
        <div className="p-4">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              <span className="flex items-center gap-2">
                {colour !== null && <VariantDot colour={colour} />}
                {`${label} · not kept`}
              </span>
            </CardTitle>
            <CardDescription>
              {messageOf("FLOW_STEP.WORKTREE_HOLDS", { kept }).text}
            </CardDescription>
            {changes}
          </CardHeader>
        </div>
        <Artifacts documents={documents} />
        {documents.length > 0 && (
          <p className="border-t px-4 py-3 text-detail-muted">
            {messageOf("FLOW_STEP.VARIANT_DOCUMENTS").text}
          </p>
        )}
      </Card>
    </div>
  );
}
