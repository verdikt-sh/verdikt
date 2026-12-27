import { FolderGit2, FolderPlus } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Empty } from "~/components/ui/empty";
import { useConnectRepo } from "~/hooks/use-connect-repo";

export function NoRepository({ what }: { what: "Flows" | "Tools" }) {
  const connect = useConnectRepo();
  return (
    <div className="flex flex-col items-center gap-5 px-8">
      <Empty
        frame="none"
        icon={<FolderGit2 aria-hidden="true" className="size-4" />}
        title="No repository connected"
      >
        {what} live in a repository. Add one to get started.
      </Empty>
      <Button size="sm" onClick={connect}>
        <FolderPlus aria-hidden="true" data-icon="inline-start" />
        Add repository
      </Button>
    </div>
  );
}
