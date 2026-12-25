import { createHook } from "node:async_hooks";

const WEB_CRYPTO_DIGEST = "HASHREQUEST";

const running = new Set<number>();

const hook = createHook({
  trackPromises: false,
  init(id, type) {
    if (type === WEB_CRYPTO_DIGEST) running.add(id);
  },
  after(id) {
    running.delete(id);
  },
  destroy(id) {
    running.delete(id);
  },
});

hook.enable();

export function hasThreadPoolWork(): boolean {
  return running.size > 0;
}
