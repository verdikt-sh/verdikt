import { createContext, use } from "react";

const ToolsSlotContext = createContext<React.ReactNode>(null);

export const ToolsSlotProvider = ToolsSlotContext.Provider;

export function useToolsSlot(): React.ReactNode {
  return use(ToolsSlotContext);
}
