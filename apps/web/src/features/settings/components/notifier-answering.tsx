import type { NotifierTool } from "@repo/sdk/notification";

import { useChangeNotifierTool } from "~/api/notification.mutations";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingSwitch } from "~/features/settings/components/setting-line";
import { notifySaveRefused } from "~/lib/notify";

export function NotifierAnswering({ tool }: { tool: NotifierTool }) {
  const { name, found, answers, replies } = tool;
  const canChoose = found?.canChoose === true;
  const canReply = found?.canReply === true;
  const change = useChangeNotifierTool((error) => {
    notifySaveRefused(error);
  });
  return (
    <SettingGroup
      title="Answering"
      note="The first answer wins, there or in Verdikt."
    >
      <SettingSwitch
        title="Approve or choose"
        detail={
          canChoose
            ? "An answer this tool brings back counts as yours."
            : "This tool cannot: its header needs a choices input and a choice output."
        }
        checked={canChoose && answers}
        disabled={!canChoose}
        onCheckedChange={(isOn) => {
          change.mutate({ name, settings: { answers: isOn } });
        }}
      />
      <SettingSwitch
        title="Reply to an agent"
        detail={
          canReply
            ? "A reply this tool brings back becomes the agent’s next prompt."
            : "This tool cannot: its header needs a can_reply input and a reply output."
        }
        checked={canReply && replies}
        disabled={!canReply}
        onCheckedChange={(isOn) => {
          change.mutate({ name, settings: { replies: isOn } });
        }}
      />
    </SettingGroup>
  );
}
