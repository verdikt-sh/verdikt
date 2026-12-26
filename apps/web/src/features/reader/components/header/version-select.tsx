import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "~/components/ui/select";
import { VariantDot } from "~/components/variant-dot";
import {
  type DocumentVersion,
  hasSeveralVersions,
  type VersionedDocument,
  versionNoteOf,
} from "~/lib/document-versions";

type VersionSelectProps = {
  document: VersionedDocument | null;
  path: string;
  onSwap: (from: string, to: string) => void;
};

function VersionLabel({ label, colour }: DocumentVersion) {
  return (
    <>
      {colour !== null && <VariantDot colour={colour} />}
      <span className="truncate">{label}</span>
    </>
  );
}

export function VersionSelect({ document, path, onSwap }: VersionSelectProps) {
  if (!hasSeveralVersions(document)) return null;
  const { versions } = document;
  const shown = versions.find(({ files }) => files.includes(path));
  return (
    <Select
      value={shown?.path ?? ""}
      onValueChange={(picked) => {
        if (picked !== shown?.path) onSwap(path, picked);
      }}
    >
      <SelectTrigger size="sm" aria-label="Version" className="max-w-48">
        <span className="flex min-w-0 items-center gap-1.5">
          {shown !== undefined && <VersionLabel {...shown} />}
        </span>
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {versions.map((version) => (
          <SelectItem key={version.path} value={version.path}>
            <VersionLabel {...version} />{" "}
            <span className="text-detail-muted">{versionNoteOf(version)}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
