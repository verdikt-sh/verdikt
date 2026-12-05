import { Link } from "@tanstack/react-router";
import { createContext, use } from "react";

import { withTab } from "~/lib/task-panels";

type TabLinkProps = Omit<React.ComponentProps<"a">, "href" | "target"> & {
  path: string;
};

const TabOpenedContext = createContext<() => void>(() => undefined);

export function TabOpenedProvider({
  onOpened,
  children,
}: {
  onOpened: () => void;
  children: React.ReactNode;
}) {
  return <TabOpenedContext value={onOpened}>{children}</TabOpenedContext>;
}

export function useTabOpened(): () => void {
  return use(TabOpenedContext);
}

export function TabLink({ path, onClick, ...props }: TabLinkProps) {
  const opened = use(TabOpenedContext);
  return (
    <Link
      {...props}
      to="."
      search={(previous) => withTab(previous, { path })}
      replace
      resetScroll={false}
      preload={false}
      onClick={(event) => {
        onClick?.(event);
        opened();
      }}
    />
  );
}
