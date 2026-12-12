import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import {
  asksFullPage,
  isFolded,
  type PanelLayout,
  readingRoom,
} from "~/features/shell/lib/panel-layout";
import { withFullPage } from "~/lib/panel-search";

type DraggedReader = {
  reading: boolean;
  fullPage: boolean;
  sidebar: PanelLayout;
  groupElementRef: React.RefObject<HTMLDivElement | null>;
};

export type FullPageDrag = {
  sidebarHeld: boolean;
  endsFullPage: () => boolean;
  onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: () => void;
};

export function useFullPageDrag({
  reading,
  fullPage,
  sidebar,
  groupElementRef,
}: DraggedReader): FullPageDrag {
  const navigate = useNavigate();
  const asked = useRef(fullPage);
  const [sidebarHeld, setSidebarHeld] = useState(false);

  useEffect(() => {
    asked.current = fullPage;
  }, [fullPage]);

  const onPointerMove = (event: React.PointerEvent<HTMLElement>): void => {
    const group = groupElementRef.current?.getBoundingClientRect();
    const dragged = event.currentTarget.hasPointerCapture(event.pointerId);
    if (!reading || !dragged || group === undefined) return;
    const room = readingRoom(sidebar, group.width);
    setSidebarHeld(!isFolded(room.sidebar));
    const full = asksFullPage({
      dragged: group.right - event.clientX,
      room: room.right,
    });
    if (full === asked.current) return;
    asked.current = full;
    void navigate({
      to: ".",
      search: (previous) => withFullPage(previous, full),
      replace: true,
      resetScroll: false,
    });
  };

  return {
    sidebarHeld,
    endsFullPage: () => asked.current,
    onPointerMove,
    onLostPointerCapture: () => {
      setSidebarHeld(false);
    },
  };
}
