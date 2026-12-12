import { PDF_ENGINE } from "~/features/reader/components/pdf/pdf-engine";
import { PdfReader } from "~/features/reader/components/pdf/pdf-reader";
import { useLoadedCode } from "~/lib/loaded-code";

type LoadedPdfReaderProps = { file: Blob; name: string };

export function LoadedPdfReader({ file, name }: LoadedPdfReaderProps) {
  const engine = useLoadedCode(PDF_ENGINE);
  if (engine === null) {
    return <div className="min-h-0 flex-1 bg-muted/40" />;
  }
  return <PdfReader engine={engine} file={file} name={name} />;
}
