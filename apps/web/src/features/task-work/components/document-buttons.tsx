import { Button } from "~/components/ui/button";
import { FileKindIcon } from "~/components/ui/document-thumbnail";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { formatCount } from "~/lib/format";
import { iconKindOf } from "~/lib/icon-kind";
import type { ShownDocument } from "~/lib/variant-documents";

function DocumentButton({
  document,
  of,
}: {
  document: ShownDocument;
  of: string | null;
}) {
  const show = useShowInReader();
  const { path, label } = document;
  return (
    <Button
      size="xs"
      variant="outline"
      title={label}
      aria-label={of === null ? undefined : `${label} of ${of}`}
      className="relative max-w-[min(100%,14rem)] min-w-0"
      onClick={() => {
        show({ path });
      }}
    >
      <FileKindIcon kind={iconKindOf(path)} tone="current" />
      <span className="truncate">{label}</span>
    </Button>
  );
}

function MoreDocuments({
  documents,
  of,
}: {
  documents: readonly ShownDocument[];
  of: string | null;
}) {
  const show = useShowInReader();
  const more = `${formatCount(documents.length)} more`;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          size="xs"
          variant="outline"
          aria-label={
            of === null ? `${more} documents` : `${more} documents of ${of}`
          }
          className="relative"
        >
          {more}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        {documents.map(({ path, label }) => (
          <DropdownMenuItem
            key={path}
            title={label}
            onSelect={() => {
              show({ path });
            }}
          >
            <FileKindIcon kind={iconKindOf(path)} tone="muted" />
            <span className="truncate">{label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DocumentButtons({
  documents,
  atMost,
  of = null,
}: {
  documents: readonly ShownDocument[];
  atMost: number;
  of?: string | null;
}) {
  const more = documents.slice(atMost);
  return (
    <>
      {documents.slice(0, atMost).map((document) => (
        <DocumentButton key={document.path} document={document} of={of} />
      ))}
      {more.length > 0 && <MoreDocuments documents={more} of={of} />}
    </>
  );
}
