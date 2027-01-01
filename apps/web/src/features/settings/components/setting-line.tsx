import { type ReactNode, useId, useRef } from "react";

import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Switch } from "~/components/ui/switch";
import { useFoundSetting } from "~/features/settings/hooks/use-found-setting";
import type { Setting } from "~/features/settings/lib/setting";

type SettingName =
  | { setting: Setting; title?: undefined }
  | { setting?: undefined; title: ReactNode };

type SettingLineProps = SettingName & {
  icon?: ReactNode;
  detail?: ReactNode;
  titleId?: string;
  detailId?: string;
  children?: ReactNode;
};

type SettingSwitchProps = SettingName & {
  detail?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
};

type SettingChoiceProps<Value extends string> = SettingName & {
  detail?: ReactNode;
  value: Value;
  options: readonly { value: Value; label: string }[];
  disabled?: boolean;
  onValueChange: (value: Value) => void;
};

export function SettingLine({
  setting,
  title,
  icon,
  detail,
  titleId,
  detailId,
  children,
}: SettingLineProps) {
  const row = useRef<HTMLDivElement>(null);
  useFoundSetting(row, setting?.id);
  return (
    <div
      ref={row}
      data-setting={setting?.id}
      className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 py-2"
    >
      <div className="min-w-0 flex-[1_1_12rem]">
        <div id={titleId} className="flex items-center gap-2 text-item">
          {icon}
          {title ?? setting?.title}
        </div>
        {detail !== undefined && (
          <div id={detailId} className="mt-0.5 text-item-detail-muted">
            {detail}
          </div>
        )}
      </div>
      {children !== undefined && (
        <div className="flex max-w-full shrink-0 items-center gap-2">
          {children}
        </div>
      )}
    </div>
  );
}

export function SettingSwitch({
  checked,
  disabled = false,
  onCheckedChange,
  ...line
}: SettingSwitchProps) {
  const titleId = useId();
  const detailId = useId();
  return (
    <SettingLine {...line} titleId={titleId} detailId={detailId}>
      <Switch
        tone="neutral"
        aria-labelledby={titleId}
        aria-describedby={line.detail === undefined ? undefined : detailId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </SettingLine>
  );
}

export function SettingChoice<Value extends string>({
  value,
  options,
  disabled = false,
  onValueChange,
  ...line
}: SettingChoiceProps<Value>) {
  const titleId = useId();
  const detailId = useId();
  return (
    <SettingLine {...line} titleId={titleId} detailId={detailId}>
      <RadioGroup
        layout="segments"
        aria-labelledby={titleId}
        aria-describedby={line.detail === undefined ? undefined : detailId}
        value={value}
        disabled={disabled}
        onValueChange={(picked) => {
          const chosen = options.find((option) => option.value === picked);
          if (chosen !== undefined) {
            onValueChange(chosen.value);
          }
        }}
      >
        {options.map((option) => (
          <RadioGroupItem
            key={option.value}
            variant="segment"
            value={option.value}
          >
            {option.label}
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </SettingLine>
  );
}
