import { createContext, useContext } from "react";

export const ShowsMembers = createContext(true);

export function useShowsMembers(): boolean {
  return useContext(ShowsMembers);
}
