import type { DocumentKind, FileContent } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";

import { useDocumentBytes } from "~/features/reader/api/document-bytes.queries";
import { ImageReader } from "~/features/reader/components/image/image-reader";
import { FileCard } from "~/features/reader/components/panel/file-card";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import { LoadedPdfReader } from "~/features/reader/components/pdf/loaded-pdf-reader";
import { MESSAGES } from "~/lib/messages";

type DrawnKind = Extract<DocumentKind, "image" | "pdf" | "other-file">;

type DrawnDocumentProps = {
  taskId: string;
  path: string;
  name: string;
  tabKey: string;
  kind: DrawnKind;
  read: FileContent;
  ofMember: boolean;
};

type DrawnBodyProps = Omit<DrawnDocumentProps, "kind"> & {
  kind: "image" | "pdf";
};

export function drawnKindOf(
  kind: DocumentKind | null,
  readable: boolean,
): DrawnKind | null {
  if (kind === "image" || kind === "pdf") return kind;
  return kind === "other-file" && !readable ? kind : null;
}

function DrawnBody({
  taskId,
  path,
  name,
  tabKey,
  kind,
  read,
  ofMember,
}: DrawnBodyProps) {
  const bytes = useDocumentBytes({
    taskId,
    path,
    version: `${read.modifiedAt}:${read.size}`,
    ofMember,
  });
  const card = (
    <FileCard
      taskId={taskId}
      path={path}
      name={name}
      size={read.size}
      ofMember={ofMember}
    />
  );
  if (bytes.error !== null) {
    return exceptionCodeOf(bytes.error) === "DOCUMENT.TOO_LARGE_TO_SHOW" ? (
      card
    ) : (
      <p className="px-4 py-3 text-row-muted">
        {MESSAGES["FILES.NOT_LOADED"].text}
      </p>
    );
  }
  if (bytes.data === undefined) {
    return <div className="min-h-0 flex-1 bg-muted/40" />;
  }
  if (bytes.data === null) {
    return <FileNotShown name={name} why="READER.NOT_IN_TASK" />;
  }
  return kind === "image" ? (
    <ImageReader tabKey={tabKey} name={name} file={bytes.data.file} />
  ) : (
    <LoadedPdfReader file={bytes.data.file} name={name} />
  );
}

export function DrawnDocument(props: DrawnDocumentProps) {
  const { kind, read } = props;
  if (kind === "other-file") {
    return (
      <FileCard
        taskId={props.taskId}
        path={props.path}
        name={props.name}
        size={read.size}
        ofMember={props.ofMember}
      />
    );
  }
  return <DrawnBody {...props} kind={kind} />;
}
