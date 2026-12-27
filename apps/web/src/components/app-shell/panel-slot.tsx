import { createContext, use, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type PanelSlotValue = {
  slot: HTMLElement | null;
  setSlot: React.Dispatch<React.SetStateAction<HTMLElement | null>>;
};

export const RightPanelShown = createContext(true);

const PanelSlotContext = createContext<PanelSlotValue | null>(null);

export function PanelSlotProvider({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  return (
    <PanelSlotContext value={{ slot, setSlot }}>{children}</PanelSlotContext>
  );
}

export function PanelSlot() {
  const setSlot = use(PanelSlotContext)?.setSlot;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (setSlot === undefined || element === null) {
      return undefined;
    }
    setSlot(element);
    return () => {
      setSlot((current) => (current === element ? null : current));
    };
  }, [setSlot]);

  return <div ref={ref} className="contents" />;
}

export function PanelPortal({ children }: { children: React.ReactNode }) {
  const element = use(PanelSlotContext)?.slot ?? null;

  return element === null ? null : createPortal(children, element);
}
