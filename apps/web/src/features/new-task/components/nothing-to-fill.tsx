import { Rocket } from "lucide-react";

import { PaneNote } from "~/features/new-task/components/pane-note";

export function NothingToFill({ token }: { token: string }) {
  return (
    <PaneNote icon={Rocket} title="Ready to launch">
      {token} needs nothing from you to start.
    </PaneNote>
  );
}
