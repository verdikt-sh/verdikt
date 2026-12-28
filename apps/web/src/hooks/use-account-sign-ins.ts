import { create } from "zustand";

import type { MessageCode } from "~/lib/messages";

type SignInLink = { url: string; manualUrl: string | null };

export type SignInFailure = { code: MessageCode; email: string | null };

export type AccountSignIn = {
  accountId: string | null;
  link: SignInLink | null;
  failure: SignInFailure | null;
};

type AccountSignInActions = {
  read: (key: string) => AccountSignIn | null;
  put: (key: string, signIn: AccountSignIn) => void;
  change: (key: string, changes: Partial<AccountSignIn>) => void;
  drop: (key: string) => void;
};

type AccountSignInState = {
  signIns: Readonly<Record<string, AccountSignIn>>;
  actions: AccountSignInActions;
};

const useAccountSignInStore = create<AccountSignInState>()((set, get) => ({
  signIns: {},
  actions: {
    read: (key) => get().signIns[key] ?? null,
    put: (key, signIn) => {
      set(({ signIns }) => ({ signIns: { ...signIns, [key]: signIn } }));
    },
    change: (key, changes) => {
      set(({ signIns }) => {
        const kept = signIns[key];
        return kept === undefined
          ? { signIns }
          : { signIns: { ...signIns, [key]: { ...kept, ...changes } } };
      });
    },
    drop: (key) => {
      set(({ signIns }) => {
        const { [key]: _, ...others } = signIns;
        return { signIns: others };
      });
    },
  },
}));

export function newAccountKeyOf(agent: string): string {
  return `new ${agent}`;
}

export function useAccountSignIn(key: string): AccountSignIn | null {
  return useAccountSignInStore((state) => state.signIns[key] ?? null);
}

export function useAccountSignIns(): Readonly<Record<string, AccountSignIn>> {
  return useAccountSignInStore((state) => state.signIns);
}

export function useAccountSignInActions(): AccountSignInActions {
  return useAccountSignInStore((state) => state.actions);
}
