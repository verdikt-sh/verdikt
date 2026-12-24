import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
  X,
} from "lucide-react";
import { Toaster as Sonner, toast, useSonner } from "sonner";

import { Button } from "~/components/ui/button";
import { useClearPlace } from "~/hooks/use-clear-place";

const EDGE_PX = 16;

const GAP_PX = 14;

const VISIBLE_TOASTS = 3;

const ICONS = {
  success: <CircleCheck className="size-4 text-success" />,
  info: <Info className="size-4" />,
  warning: <TriangleAlert className="size-4 text-warning" />,
  error: <OctagonX className="size-4 text-destructive" />,
  loading: (
    <LoaderCircle className="size-4 animate-spin motion-reduce:animate-pulse!" />
  ),
  close: <X className="size-3" />,
};

function readToasts() {
  const list = document.querySelector<HTMLElement>("[data-sonner-toaster]");
  const front = list?.querySelector<HTMLElement>('[data-front="true"]');
  if (list === null || front === null || front === undefined) {
    return null;
  }
  const heights = [
    ...list.querySelectorAll<HTMLElement>('[data-visible="true"]'),
  ].map((shown) =>
    Number.parseFloat(shown.style.getPropertyValue("--initial-height")),
  );
  const gaps = Math.max(0, heights.length - 1) * GAP_PX;
  const width = front.offsetWidth;
  return {
    element: list,
    sizes: {
      unfolded: {
        width,
        height: heights.reduce((sum, one) => sum + one, gaps),
      },
      folded: { width, height: front.offsetHeight + gaps },
    },
    held: front.dataset.expanded === "true",
  };
}

function Toaster() {
  const { toasts } = useSonner();
  const { x, y } = useClearPlace({
    shown: toasts.length > 0,
    corner: "bottom-right",
    edge: EDGE_PX,
    read: readToasts,
  });
  return (
    <Sonner
      position="bottom-right"
      offset={{ bottom: EDGE_PX + y, right: EDGE_PX + x }}
      gap={GAP_PX}
      visibleToasts={VISIBLE_TOASTS}
      duration={6000}
      theme="light"
      hotkey={[]}
      customAriaLabel="Notifications"
      icons={ICONS}
      closeButton
      toastOptions={{
        closeButtonAriaLabel: "Dismiss",
        classNames: {
          description: "text-item-detail-muted",
          error: "flex-wrap",
          success: "flex-wrap",
          warning: "flex-wrap",
          content: "min-w-0 flex-1",
        },
      }}
    />
  );
}

type Notice = {
  text: string;
  detail?: string | undefined;
  action?: string | undefined;
  id?: string | undefined;
  tone?: "neutral" | "success" | "warning" | "error" | undefined;
  stays?: boolean | undefined;
  blurOnAction?: boolean | undefined;
  onAction?: (() => void) | undefined;
  reportLabel?: string | undefined;
  onReport?: ((anchor: DOMRect) => void) | undefined;
};

const POSTS = {
  neutral: toast,
  success: toast.success,
  warning: toast.warning,
  error: toast.error,
} as const;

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

type Choice = { label: string; onClick: (button: HTMLElement) => void };

function ToastChoices({
  action,
  report,
  onChosen,
}: {
  action: Choice | null;
  report: Choice | null;
  onChosen: () => void;
}) {
  return (
    <div className="flex basis-full gap-2 pl-5.5">
      {action !== null && (
        <Button
          variant="outline"
          size="xs"
          onClick={({ currentTarget }) => {
            action.onClick(currentTarget);
            onChosen();
          }}
        >
          {action.label}
        </Button>
      )}
      {report !== null && (
        <Button
          variant="outline-brand"
          size="xs"
          onClick={({ currentTarget }) => {
            report.onClick(currentTarget);
            onChosen();
          }}
        >
          {report.label}
        </Button>
      )}
    </div>
  );
}

function rectOfToast(button: HTMLElement): DOMRect {
  const toastElement = button.closest("[data-sonner-toast]") ?? button;
  return toastElement.getBoundingClientRect();
}

function showNotice({
  text,
  detail,
  action,
  id,
  tone = "neutral",
  stays = false,
  blurOnAction,
  onAction,
  reportLabel = "Report",
  onReport,
}: Notice): () => void {
  const toastId = id === undefined ? undefined : toastIdOf(id);
  const closing = (): void => {
    if (id !== undefined && toastIds.get(id) === toastId) {
      toastIds.delete(id);
    }
  };
  const choice: Choice | null =
    action === undefined || onAction === undefined
      ? null
      : {
          label: action,
          onClick: (button) => {
            closing();
            if (blurOnAction === true) {
              button.blur();
            }
            onAction();
          },
        };
  const report: Choice | null =
    onReport === undefined
      ? null
      : {
          label: reportLabel,
          onClick: (button) => {
            closing();
            const anchor = rectOfToast(button);
            button.blur();
            onReport(anchor);
          },
        };
  const below = report !== null || (tone === "success" && choice !== null);
  const choices = below ? (
    <ToastChoices
      action={choice}
      report={report}
      onChosen={() => toast.dismiss(shown)}
    />
  ) : (
    choice && {
      label: choice.label,
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        choice.onClick(event.currentTarget);
      },
    }
  );
  const shown = POSTS[tone](text, {
    ...(toastId === undefined ? {} : { id: toastId }),
    ...(stays ? { duration: Number.POSITIVE_INFINITY } : {}),
    description: detail,
    onAutoClose: closing,
    onDismiss: closing,
    action: choices,
  });
  return () => toast.dismiss(shown);
}

export { showNotice, Toaster, toast };
