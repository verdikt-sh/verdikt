import { useOpenFlow } from "~/api/flow.mutations";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import { notifyFailure } from "~/lib/notify";

export function useOpenFlowInEditor(): {
  editor: string;
  open: (id: string) => void;
} | null {
  const name = useDefaultEditorName();
  const openFlow = useOpenFlow();
  if (name === undefined) {
    return null;
  }
  return {
    editor: name,
    open: (id) => {
      openFlow.mutate(
        { id },
        {
          onError: (error) => {
            notifyFailure(error, { code: "UNEXPECTED", values: { name } });
          },
        },
      );
    },
  };
}
