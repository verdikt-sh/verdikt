import { TaskStateDot } from "~/components/task-state-dot";
import { Banner } from "~/components/ui/banner";
import { endedNoteOf, type PickedUpEnding } from "~/lib/picked-up-task";

export function SessionEndedBar({ ending }: { ending: PickedUpEnding }) {
  return (
    <Banner
      tone="muted"
      role="status"
      edge="bottom"
      fit="wrap"
      icon={<TaskStateDot state="off" />}
      title={endedNoteOf(ending)}
    />
  );
}
