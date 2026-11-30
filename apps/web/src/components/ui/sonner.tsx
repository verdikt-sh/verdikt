import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
  X,
} from "lucide-react";
import { Toaster as Sonner, toast } from "sonner";

const ICONS = {
  success: <CircleCheck className="size-4" />,
  info: <Info className="size-4" />,
  warning: <TriangleAlert className="size-4" />,
  error: <OctagonX className="size-4 text-destructive" />,
  loading: (
    <LoaderCircle className="size-4 animate-spin motion-reduce:animate-pulse!" />
  ),
  close: <X className="size-3" />,
};

function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      offset={16}
      duration={6000}
      theme="light"
      hotkey={[]}
      customAriaLabel="Notifications"
      icons={ICONS}
      closeButton
      toastOptions={{
        closeButtonAriaLabel: "Dismiss",
        classNames: { description: "text-item-detail-muted" },
      }}
    />
  );
}

type Notice = {
  text: string;
  detail?: string | undefined;
  action?: string | undefined;
  id?: string | undefined;
  error?: boolean | undefined;
  blurOnAction?: boolean | undefined;
  onAction?: (() => void) | undefined;
};

const toastIds = new Map<string, string>();
let toastsShown = 0;

function toastIdOf(id: string): string {
  const onScreen = toastIds.get(id);
  if (onScreen !== undefined) {
    return onScreen;
  }
  toastsShown += 1;
  const fresh = `${id}#${String(toastsShown)}`;
  toastIds.set(id, fresh);
  return fresh;
}

function showNotice({
  text,
  detail,
  action,
  id,
  error,
  blurOnAction,
  onAction,
}: Notice): () => void {
  const toastId = id === undefined ? undefined : toastIdOf(id);
  const closing = (): void => {
    if (id !== undefined && toastIds.get(id) === toastId) {
      toastIds.delete(id);
    }
  };
  const shown = (error === true ? toast.error : toast)(text, {
    ...(toastId === undefined ? {} : { id: toastId }),
    description: detail,
    onAutoClose: closing,
    onDismiss: closing,
    action:
      action === undefined || onAction === undefined
        ? undefined
        : {
            label: action,
            onClick: (event) => {
              closing();
              if (blurOnAction === true) {
                event.currentTarget.blur();
              }
              onAction();
            },
          },
  });
  return () => toast.dismiss(shown);
}

export { showNotice, Toaster, toast };
