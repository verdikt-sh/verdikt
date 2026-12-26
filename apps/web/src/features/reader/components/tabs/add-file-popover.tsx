import { FilesView } from "~/features/reader/components/files/files-view";
import { FilesPopover } from "~/features/reader/components/tabs/files-popover";
import type { VersionedDocument } from "~/lib/document-versions";

type AddFilePopoverProps = {
  taskId: string;
  branch: string | null;
  worktreePath: string | null;
  documents: readonly VersionedDocument[] | null;
  failed: boolean;
  openTabs: readonly string[];
  readAt: Date;
  onCopyBranch: (branch: string) => void;
  onWarm: () => void;
};

export function AddFilePopover({
  branch,
  onCopyBranch,
  ...files
}: AddFilePopoverProps) {
  return (
    <FilesPopover branch={branch} onCopyBranch={onCopyBranch}>
      {(close) => <FilesView {...files} onOpened={close} />}
    </FilesPopover>
  );
}
