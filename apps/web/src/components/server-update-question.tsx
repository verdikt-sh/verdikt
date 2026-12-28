import type { OrganisationServerUpdate } from "@repo/sdk";

import { loadedCode, loadedComponent } from "~/lib/loaded-code";

const ServerUpdateDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/components/server-update-dialog").then(
        (module) => module.ServerUpdateDialog,
      ),
    "server update question",
  ),
);

type ServerUpdateQuestionProps = {
  update: OrganisationServerUpdate;
  opener: HTMLElement | null;
  onClose: () => void;
  onUpdate: (version: string) => void;
};

export function ServerUpdateQuestion({
  update,
  opener,
  onClose,
  onUpdate,
}: ServerUpdateQuestionProps) {
  const { organisation, version, way, offered } = update;
  if (opener === null || offered === null || way === "unknown") {
    return null;
  }
  return (
    <ServerUpdateDialog
      organisation={organisation}
      version={version}
      way={way}
      offered={offered}
      focus={{ opener, moveOn: () => undefined }}
      onClose={onClose}
      onUpdate={() => {
        onUpdate(offered.version);
      }}
    />
  );
}
