import type { ArchivedFile, ArchivedTaskView } from "@repo/sdk/archive";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useNavigate, useParams } from "@tanstack/react-router";

import {
  type ArchivedPath,
  useArchivedDocument,
  useArchivedDocumentBytes,
  useArchivedDocuments,
} from "~/api/archive.queries";
import { ArchivedHeader } from "~/components/app-shell/archived-header";
import {
  ArchivedNote,
  taskItemOf,
  WithArchivedTask,
} from "~/components/app-shell/archived-page-state";
import { LoadingIndicator } from "~/components/loading-indicator";
import { ImageReader } from "~/features/reader/components/image/image-reader";
import { drawnKindOf } from "~/features/reader/components/panel/drawn-document";
import { FileCard } from "~/features/reader/components/panel/file-card";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import {
  isReadable,
  ReaderBody,
} from "~/features/reader/components/panel/reader-body";
import { LoadedPdfReader } from "~/features/reader/components/pdf/loaded-pdf-reader";
import type { ShownPlace } from "~/features/reader/hooks/use-panel-state";
import { fileName } from "~/features/reader/lib/file-path";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";
import { useOrganisationName } from "~/hooks/use-organisation-name";
import { archivedDocumentLink } from "~/lib/archived-link";
import { messageText } from "~/lib/message-text";
import { MESSAGES } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";
import { pathInTaskFolder } from "~/lib/task-folder";

const FROM = "/_app/archived/tasks/$archivedTaskId/documents/$";

const OPENED: ShownPlace = { view: "rendered", lines: null, at: null };

function keyOf({ taskId, path }: ArchivedPath): string {
  return `archived:${taskId}:${path}`;
}

function useArchivedLinks(taskId: string): ReaderLinks {
  const navigate = useNavigate();
  const documents = useArchivedDocuments(taskId).data?.documents ?? [];
  return {
    resolvePaths: (written) =>
      Promise.resolve(
        new Map(
          written.flatMap((name) => {
            const found = documents.find(
              ({ path }) => path === name || pathInTaskFolder(path) === name,
            );
            return found === undefined
              ? []
              : [[name, { path: found.path, target: "tab" as const }]];
          }),
        ),
      ),
    onOpenPath: ({ path }) => {
      void navigate(archivedDocumentLink(taskId, path));
    },
    onOpenLink: openOutside,
    editorName: "",
  };
}

function DrawnFile({
  at,
  kind,
  size,
  organisation,
}: {
  at: ArchivedPath;
  kind: "image" | "pdf";
  size: number;
  organisation: string;
}) {
  const onServer = useArchivedDocuments(at.taskId).data?.place === "server";
  const bytes = useArchivedDocumentBytes(at);
  const name = fileName(at.path);
  if (bytes.error !== null) {
    return exceptionCodeOf(bytes.error) === "DOCUMENT.TOO_LARGE_TO_SHOW" ? (
      <FileCard {...at} name={name} size={size} opens={false} />
    ) : (
      <ArchivedNote text={MESSAGES["FILES.NOT_LOADED"].text} />
    );
  }
  if (bytes.data === undefined) {
    return onServer ? (
      <ArchivedNote
        busy
        text={messageText("ARCHIVED.DOWNLOADING", { organisation })}
      />
    ) : (
      <LoadingIndicator />
    );
  }
  if (bytes.data === null) {
    return onServer ? (
      <ArchivedNote
        text={messageText("ARCHIVED.DOCUMENT_UNREACHABLE", { organisation })}
      />
    ) : (
      <FileNotShown name={name} why="READER.NOT_IN_TASK" />
    );
  }
  return kind === "image" ? (
    <ImageReader tabKey={keyOf(at)} name={name} file={bytes.data.file} />
  ) : (
    <LoadedPdfReader file={bytes.data.file} name={name} />
  );
}

function FileShown({
  at,
  file,
  organisation,
}: {
  at: ArchivedPath;
  file: ArchivedFile;
  organisation: string;
}) {
  const links = useArchivedLinks(at.taskId);
  const documents = useArchivedDocuments(at.taskId).data?.documents ?? [];
  const name = fileName(at.path);
  const kind = documents.find(({ path }) => path === at.path)?.kind ?? null;
  const drawn = drawnKindOf(kind, isReadable(file));
  if (drawn === "image" || drawn === "pdf") {
    return (
      <DrawnFile
        at={at}
        kind={drawn}
        size={file.size}
        organisation={organisation}
      />
    );
  }
  if (drawn !== null || !isReadable(file)) {
    return <FileCard {...at} name={name} size={file.size} opens={false} />;
  }
  return (
    <ReaderBody
      document={{
        id: keyOf(at),
        name,
        path: at.path,
        text: file.content,
        fingerprint: file.fingerprint,
      }}
      kind={file.kind}
      place={OPENED}
      links={links}
      shown
      live
      comments={undefined}
      onAnchorChange={() => undefined}
    />
  );
}

function DocumentShown({
  task,
  path,
}: {
  task: ArchivedTaskView;
  path: string;
}) {
  const at = { taskId: task.id, path };
  const organisation = useOrganisationName(task.orgId);
  const listed = useArchivedDocuments(task.id);
  const read = useArchivedDocument(at);
  if (read.data === undefined) {
    if (read.isError) {
      return <ArchivedNote text={MESSAGES["FILES.NOT_LOADED"].text} />;
    }
    return listed.data?.place === "server" ? (
      <ArchivedNote
        busy
        text={messageText("ARCHIVED.DOWNLOADING", { organisation })}
      />
    ) : (
      <LoadingIndicator />
    );
  }
  const { kind, file } = read.data;
  if (kind === "unreachable") {
    return (
      <ArchivedNote
        text={messageText("ARCHIVED.DOCUMENT_UNREACHABLE", { organisation })}
      />
    );
  }
  return file === null ? (
    <FileNotShown name={fileName(path)} why="READER.NOT_IN_TASK" />
  ) : (
    <FileShown at={at} file={file} organisation={organisation} />
  );
}

export function ArchivedDocumentContainer() {
  const { archivedTaskId, _splat: path = "" } = useParams({ from: FROM });
  return (
    <WithArchivedTask taskId={archivedTaskId}>
      {(task) => (
        <main
          aria-label="Archived document"
          className="flex min-h-0 flex-1 flex-col"
        >
          <ArchivedHeader
            item={taskItemOf(task)}
            within={task}
            title={pathInTaskFolder(path) ?? path}
          />
          <DocumentShown key={path} task={task} path={path} />
        </main>
      )}
    </WithArchivedTask>
  );
}
