import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { toast } from "sonner";
import { afterAll, afterEach } from "vitest";

const LONGER_THAN_ANY_TEST_TIMEOUT_MS = 60_000;

const TOAST_LEAVES_AFTER_MS = 200;

const startTimer = globalThis.setTimeout;

configure({ asyncUtilTimeout: LONGER_THAN_ANY_TEST_TIMEOUT_MS });

afterEach(() => {
  cleanup();
  toast.dismiss();
});

afterAll(async () => {
  if (toast.getHistory().length === 0) return;
  await new Promise<void>((resolve) => {
    startTimer(resolve, TOAST_LEAVES_AFTER_MS);
  });
});
