import * as ResizablePrimitive from "react-resizable-panels";

import { cn } from "~/lib/cn";

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      disableCursor
      className={cn("size-full overflow-clip!", className)}
      {...props}
    />
  );
}

function ResizablePanel(props: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

function ResizableHandle({
  className,
  ...props
}: ResizablePrimitive.SeparatorProps) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        "group/handle app-no-drag relative z-20 -mx-1 w-2 cursor-col-resize outline-none data-[separator=disabled]:invisible",
        className,
      )}
      {...props}
    >
      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent group-data-[separator=active]/handle:bg-ring group-data-[separator=focus]/handle:bg-ring group-data-[separator=hover]/handle:bg-ring/70" />
    </ResizablePrimitive.Separator>
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
