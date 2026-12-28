import { buildDocUrl } from "@repo/sdk/doc-url";
import { Copy, Folder, Link2, type LucideIcon } from "lucide-react";

import { useCachedDocumentListed } from "~/api/document.queries";
import { useCachedWorktreePath } from "~/api/task-list.queries";
import { useMemberDocumentPath } from "~/api/team.queries";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { type ClipboardContent, writeClipboard } from "~/lib/clipboard";
import { ownDocumentPath } from "~/lib/doc-path";
import { type Message, messageOf } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";
import { type SharingPause, sharingPauseOf } from "~/lib/sharing-pause";

export type CopyChoice = {
  kind: "contents" | "path" | "link";
  label: string;
  icon: LucideIcon;
  copy: () => Promise<boolean>;
  announce: () => void;
  disabledReason: Message | null;
};

export type DocumentContents = { text: string; html: (() => string) | null };

export type DocumentCopyTarget = {
  taskId: string;
  path: string;
  ofMember: boolean;
  shown: boolean;
  contents: DocumentContents | null;
  lines: string | null;
};

type CopyKind = CopyChoice["kind"];

const SHOWN_AS: Record<
  CopyKind,
  Pick<CopyChoice, "kind" | "label" | "icon">
> = {
  contents: { kind: "contents", label: "Copy contents", icon: Copy },
  path: { kind: "path", label: "Copy path", icon: Folder },
  link: { kind: "link", label: "Copy link", icon: Link2 },
};

const NO_CHOICES: readonly CopyChoice[] = [];

function copiesNothing(): Promise<boolean> {
  return Promise.resolve(false);
}

function announcesNothing(): void {}

function pausedReason(pause: SharingPause): Message {
  return pause.outdated === "app"
    ? messageOf("DOC_LINK.COPY_PAUSED_APP", {
        neededVersion: pause.neededVersion,
      })
    : messageOf("DOC_LINK.COPY_PAUSED_SERVER", {
        neededVersion: pause.neededVersion,
        organisation: pause.organisation,
      });
}

async function copied(
  content: ClipboardContent,
  refused:
    | "DOC_LINK.NOT_COPIED"
    | "DOC_PATH.NOT_COPIED"
    | "DOC_CONTENTS.NOT_COPIED",
): Promise<boolean> {
  const done = await writeClipboard(content);
  if (!done) {
    notifyFailure(null, refused);
  }
  return done;
}

function clipboardContentOf({
  text,
  html,
}: DocumentContents): ClipboardContent {
  return { text, html: html === null ? null : html() };
}

function useShared({ taskId, path, ofMember }: DocumentCopyTarget): boolean {
  const listed = useCachedDocumentListed(ofMember ? null : taskId, path);
  return ofMember || listed;
}

function useLinkChoice(target: DocumentCopyTarget): CopyChoice | null {
  const { connection } = useCurrentConnection();
  const shared = useShared(target);
  if (connection === null || !shared) {
    return null;
  }
  const pause = sharingPauseOf(connection);
  if (pause !== null) {
    return {
      ...SHOWN_AS.link,
      copy: copiesNothing,
      announce: announcesNothing,
      disabledReason: pausedReason(pause),
    };
  }
  const { taskId, path } = target;
  const url = buildDocUrl({ server: connection.server.origin, taskId, path });
  if (url === null) {
    return null;
  }
  return {
    ...SHOWN_AS.link,
    copy: () => copied({ text: url, html: null }, "DOC_LINK.NOT_COPIED"),
    announce: () => {
      notify("DOC_LINK.COPIED", { link: url });
    },
    disabledReason: null,
  };
}

function useAbsolutePath({
  taskId,
  path,
  ofMember,
  shown,
}: DocumentCopyTarget): string | null {
  const root = useCachedWorktreePath(ofMember ? null : taskId);
  const memberCopy = useMemberDocumentPath(
    ofMember && shown ? { taskId, path } : null,
  );
  return ofMember ? memberCopy : ownDocumentPath(root, path);
}

function pathChoiceOf(
  absolute: string | null,
  lines: string | null,
): CopyChoice | null {
  if (absolute === null) {
    return null;
  }
  const path = lines === null ? absolute : `${absolute}:${lines}`;
  return {
    ...SHOWN_AS.path,
    copy: () => copied({ text: path, html: null }, "DOC_PATH.NOT_COPIED"),
    announce: () => {
      notify("DOC_PATH.COPIED", { path });
    },
    disabledReason: null,
  };
}

function contentsChoiceOf(
  contents: DocumentContents | null,
  name: string,
): CopyChoice | null {
  if (contents === null) {
    return null;
  }
  return {
    ...SHOWN_AS.contents,
    copy: () => copied(clipboardContentOf(contents), "DOC_CONTENTS.NOT_COPIED"),
    announce: () => {
      notify("DOC_CONTENTS.COPIED", { name });
    },
    disabledReason: null,
  };
}

export function useDocumentCopy(
  target: DocumentCopyTarget,
): readonly CopyChoice[] {
  const link = useLinkChoice(target);
  const path = pathChoiceOf(useAbsolutePath(target), target.lines);
  const contents = contentsChoiceOf(
    target.contents,
    target.path.split("/").at(-1) ?? target.path,
  );
  if (link === null && path === null && contents === null) {
    return NO_CHOICES;
  }
  return [contents, path, link].filter((choice) => choice !== null);
}
