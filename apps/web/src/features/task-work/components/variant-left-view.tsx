import { Link } from "@tanstack/react-router";
import { FileText, MessageSquare } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { VariantDot } from "~/components/variant-dot";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import type { VariantColour } from "~/lib/variant-colour";

type VariantDocument = { name: string; path: string };

type VariantTranscript = {
  sessionId: string;
  title: string;
  at: string;
};

export type VariantLeftViewProps = {
  taskId: string;
  label: string;
  colour: VariantColour | null;
  documents: readonly VariantDocument[];
  transcript: VariantTranscript | null;
  now: Date;
};

const ROW = "flex h-11 items-center gap-3 border-t px-4 text-item";

function Artifacts({ documents }: { documents: readonly VariantDocument[] }) {
  const show = useShowInReader();
  if (documents.length === 0) {
    return (
      <p className="border-t px-4 py-3 text-detail-muted">
        No artifact was kept.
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

function Transcript({
  taskId,
  transcript,
  now,
}: Pick<VariantLeftViewProps, "taskId" | "now"> & {
  transcript: VariantTranscript;
}) {
  return (
    <section>
      <div className="border-t px-4 py-3 text-item font-medium">Transcript</div>
      <Link
        to="/tasks/$taskId/sessions/$sessionId"
        params={{ taskId, sessionId: transcript.sessionId }}
        className={cn(ROW, "hover:bg-accent/50")}
      >
        <MessageSquare
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 truncate">{transcript.title}</span>
        <span className="shrink-0 text-detail-muted tabular-nums">
          {`${formatAge(new Date(transcript.at), now)} · read only`}
        </span>
      </Link>
    </section>
  );
}

export function VariantLeftView({
  taskId,
  label,
  colour,
  documents,
  transcript,
  now,
}: VariantLeftViewProps) {
  return (
    <div className="mx-auto w-full max-w-2xl p-6">
      <Card size="list">
        <CardHeader className="py-4">
          <CardTitle role="heading" aria-level={2}>
            <span className="flex items-center gap-2">
              {colour !== null && <VariantDot colour={colour} />}
              {`${label} · not kept`}
            </span>
          </CardTitle>
          <CardDescription>
            {messageOf("FLOW_STEP.VARIANT_GONE").text}
          </CardDescription>
        </CardHeader>
        <Artifacts documents={documents} />
        {transcript !== null && (
          <Transcript taskId={taskId} transcript={transcript} now={now} />
        )}
        {documents.length > 0 && (
          <p className="border-t px-4 py-3 text-detail-muted">
            {messageOf("FLOW_STEP.VARIANT_DOCUMENTS").text}
          </p>
        )}
      </Card>
    </div>
  );
}
