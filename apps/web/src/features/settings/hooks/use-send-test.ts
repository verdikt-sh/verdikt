import type { NotifierTool } from "@repo/sdk/notification";

import { useTestNotifierTool } from "~/api/notification.mutations";
import { awaitsAnswer } from "~/features/settings/lib/notifier-tool";
import { notify, notifyFailure } from "~/lib/notify";

export function useSendTest(tool: NotifierTool): {
  sending: boolean;
  send: () => void;
} {
  const { name } = tool;
  const code = awaitsAnswer(tool)
    ? "NOTIFICATION.TEST_WAITING"
    : "NOTIFICATION.TEST_SENT";
  const test = useTestNotifierTool({
    onSent: () => {
      notify(code, { tool: name });
    },
    onFailed: (error) => {
      notifyFailure(error, "NOTIFICATION.TEST_NOT_SENT");
    },
  });
  return {
    sending: test.isPending,
    send: () => {
      test.mutate({ name });
    },
  };
}
