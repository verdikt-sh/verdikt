import type { StartSecret } from "@repo/sdk";
import { useState } from "react";

import { useSetSecret } from "~/api/secret.mutations";
import { useShortestSecret } from "~/api/secret.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import {
  notSetOf,
  notSetTextOf,
  type SecretNotSet,
} from "~/lib/secret-refusal";

const UNWRITABLE: SecretNotSet = { state: "unwritable", refusal: null };

type ByName = Readonly<Record<string, string>>;

type SecretEntry = {
  values: ByName;
  errors: ByName;
  saving: boolean;
  change: (name: string, value: string) => void;
  save: () => Promise<string | null>;
};

export function useSecretEntry(asked: readonly StartSecret[]): SecretEntry {
  const shown = useShownSpace();
  const set = useSetSecret({ space: shown.current });
  const shortest = useShortestSecret(asked.length > 0);
  const [values, setValues] = useState<ByName>({});
  const [errors, setErrors] = useState<ByName>({});
  const [saving, setSaving] = useState(false);

  const valueOf = (name: string): string => values[name] ?? "";

  const setOne = async (name: string): Promise<SecretNotSet | null> => {
    try {
      return notSetOf(
        await set.mutateAsync({
          name,
          value: valueOf(name),
          flows: null,
          tools: [],
        }),
      );
    } catch {
      return UNWRITABLE;
    }
  };

  const setAll = async (): Promise<ByName> => {
    const short = asked.filter(({ name }) => valueOf(name).length < shortest);
    if (short.length > 0) {
      const text = messageOf("SECRET.TOO_SHORT", {
        shortest: formatCount(shortest),
      }).text;
      return Object.fromEntries(short.map(({ name }) => [name, text]));
    }
    for (const { name } of asked) {
      const notSet = await setOne(name);
      if (notSet !== null) {
        return { [name]: notSetTextOf(notSet, shortest) };
      }
    }
    return {};
  };

  return {
    values,
    errors,
    saving,
    change: (name, value) => {
      setValues((current) => ({ ...current, [name]: value }));
      setErrors({});
    },
    save: async () => {
      setSaving(true);
      const refused = await setAll();
      setErrors(refused);
      setSaving(false);
      return asked.find(({ name }) => name in refused)?.name ?? null;
    },
  };
}
