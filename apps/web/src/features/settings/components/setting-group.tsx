import { type ReactNode, type Ref, useRef } from "react";

import { PageSection } from "~/components/app-shell/page";
import { useFoundSetting } from "~/features/settings/hooks/use-found-setting";
import type { Setting } from "~/features/settings/lib/setting";

type SettingGroupProps = {
  mark?: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
} & (
  | { setting: Setting; title?: undefined }
  | { setting?: undefined; title: string }
);

export function SettingGroup({
  setting,
  title,
  note,
  children,
  ...section
}: SettingGroupProps) {
  const group = useRef<HTMLDivElement>(null);
  useFoundSetting(group, setting?.id);
  return (
    <div
      ref={group}
      id={setting?.id}
      data-setting={setting?.id}
      className="mb-9"
    >
      <PageSection
        {...section}
        look="ruled"
        title={title ?? setting?.title ?? ""}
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
