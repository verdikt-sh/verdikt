import type { ReactNode, Ref } from "react";

import { PageSection } from "~/components/app-shell/page";

type SettingGroupProps = {
  title: string;
  note?: ReactNode;
  action?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
};

export function SettingGroup({
  note,
  children,
  ...section
}: SettingGroupProps) {
  return (
    <div className="mb-9">
      <PageSection
        {...section}
        look="ruled"
        titleRole="group"
        description={note}
      >
        {children}
      </PageSection>
    </div>
  );
}

export function SettingNote({ children }: { children: ReactNode }) {
  return <p className="py-3 text-note-muted">{children}</p>;
}
