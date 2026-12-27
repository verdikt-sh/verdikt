import type { ReactNode } from "react";

import { CommentsSlotProvider } from "~/features/reader/components/panel/comments-slot";
import type { MemberPanel } from "~/features/reader/components/panel/member-panel";
import type { Panel } from "~/features/reader/components/panel/panel";
import { ToolsSlotProvider } from "~/features/reader/components/panel/tools-slot";
import { useOnMemberDocuments } from "~/hooks/use-task-on-screen";
import { loadedCode, useLoadedCode } from "~/lib/loaded-code";

function ownPanel(module: { Panel: typeof Panel }): ReactNode {
  return <module.Panel />;
}

function memberPanel(module: { MemberPanel: typeof MemberPanel }): ReactNode {
  return <module.MemberPanel />;
}

const OWN_PANEL = loadedCode(
  () => import("~/features/reader/components/panel/panel").then(ownPanel),
  "reader",
);

const MEMBER_PANEL = loadedCode(
  () =>
    import("~/features/reader/components/panel/member-panel").then(memberPanel),
  "reader",
);

export function ReaderPanelContainer({
  comments,
  tools,
}: {
  comments?: ReactNode;
  tools?: ReactNode;
}) {
  const onMemberDocuments = useOnMemberDocuments();
  const panel = useLoadedCode(
    onMemberDocuments === false ? OWN_PANEL : MEMBER_PANEL,
  );
  return (
    <CommentsSlotProvider value={comments}>
      <ToolsSlotProvider value={tools}>
        {onMemberDocuments === null ? null : panel}
      </ToolsSlotProvider>
    </CommentsSlotProvider>
  );
}
