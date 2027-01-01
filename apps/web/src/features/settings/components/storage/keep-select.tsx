import type { KeepRuleName } from "@repo/sdk";
import type { RefObject } from "react";

import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import {
  type ChooseKeep,
  INHERITED,
} from "~/features/settings/hooks/use-keep-rule-change";
import {
  KEEP_OPTIONS,
  keepOptionOf,
} from "~/features/settings/lib/keep-options";
import type { StorageView } from "~/features/settings/lib/storage-view";

type KeepSelectProps = {
  name: KeepRuleName;
  label: string;
  view: StorageView;
  value: string;
  control?: RefObject<HTMLButtonElement | null>;
  onChoose: ChooseKeep;
};

export function KeepSelect({
  name,
  label,
  view: { isDefault, defaults },
  value,
  control,
  onChoose,
}: KeepSelectProps) {
  const byDefault = keepOptionOf(name, defaults.keep).label;
  const options = isDefault
    ? KEEP_OPTIONS[name]
    : [
        { id: INHERITED, label: `Default (${byDefault})` },
        ...KEEP_OPTIONS[name],
      ];
  return (
    <PlainSelect
      label={label}
      value={value}
      options={options}
      control={control}
      className="w-full"
      onChoose={({ id }, opener) => {
        onChoose({ name, optionId: id, opener });
      }}
    />
  );
}
