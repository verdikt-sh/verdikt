import type { ReactNode } from "react";

import type { Box } from "~/features/task-view/lib/flow-graph";

type PlacedBoxProps = { box: Box; children: ReactNode; hidden?: boolean };

export function PlacedBox({ box, children, hidden }: PlacedBoxProps) {
  return (
    <div
      aria-hidden={hidden}
      style={{
        "--box-x": `${box.x}px`,
        "--box-y": `${box.y}px`,
        "--box-width": `${box.width}px`,
        "--box-height": `${box.height}px`,
      }}
      className="absolute top-(--box-y) left-(--box-x) flex h-(--box-height) w-(--box-width) items-center justify-center"
    >
      {children}
    </div>
  );
}
