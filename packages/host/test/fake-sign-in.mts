import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OWN_EMAIL = "robin@example.com";
const POLL_MS = 100;

export type FakeSignIn = {
  email: () => string | null;
  finished: () => Promise<void>;
  signOut: () => void;
};

export function fakeSignIn({
  state,
  home,
  ownSignedOut,
}: {
  state: string;
  home: string | null;
  ownSignedOut: boolean;
}): FakeSignIn {
  const browser = `${state}.browser`;
  const kept = home === null ? null : join(home, "signed-in-as");
  return {
    email: () => {
      if (kept === null) return ownSignedOut ? null : OWN_EMAIL;
      return existsSync(kept) ? readFileSync(kept, "utf8") : null;
    },
    finished: async () => {
      while (!existsSync(browser)) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      const email = readFileSync(browser, "utf8");
      rmSync(browser);
      if (kept !== null) writeFileSync(kept, email);
    },
    signOut: () => {
      if (kept !== null) rmSync(kept, { force: true });
    },
  };
}
