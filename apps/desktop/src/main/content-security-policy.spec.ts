import { describe, expect, it } from "vitest";

import {
  contentSecurityPolicyFor,
  documentFrameContentSecurityPolicy,
  devServerContentSecurityPolicy,
  strictContentSecurityPolicy,
  wasmWorkerContentSecurityPolicy,
} from "./content-security-policy.js";

const WORKER = "/assets/reader-engine.wasm-worker-uJZo_K-cY.js";

describe("content security policy", () => {
  it("only allows the app's own scripts in production", () => {
    const policy = strictContentSecurityPolicy();

    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toContain("unsafe-eval");
  });

  it("lets the reader draw an image from a blob and run the PDF worker from the app itself", () => {
    const policy = strictContentSecurityPolicy();

    expect(policy).toMatch(/(^|; )img-src [^;]*blob:/);
    expect(policy).toMatch(/(^|; )worker-src 'self'/);
    expect(policy).not.toContain("wasm-unsafe-eval");
  });

  it("lets the page embed its document frame's scheme and nothing else", () => {
    for (const policy of [
      strictContentSecurityPolicy(),
      devServerContentSecurityPolicy("http://localhost:5173"),
    ]) {
      expect(policy).toMatch(/(^|; )frame-src verdikt-document:(;|$)/);
    }
    expect(documentFrameContentSecurityPolicy()).toContain("frame-src 'none'");
  });

  it("lets the dev server run HMR over its own socket", () => {
    const policy = devServerContentSecurityPolicy("http://localhost:5173");

    expect(policy).toContain("connect-src 'self' ws://localhost:5173");
    expect(policy).toContain("'unsafe-eval'");
  });

  it("lets only a wasm worker's script compile WebAssembly, and nothing else", () => {
    const worker = wasmWorkerContentSecurityPolicy();

    expect(worker).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(worker).not.toContain("'unsafe-eval'");
    expect(worker.replace(" 'wasm-unsafe-eval'", "")).toBe(
      strictContentSecurityPolicy(),
    );
  });

  it("gives the token to the reader's worker script alone", () => {
    expect(contentSecurityPolicyFor(WORKER)).toBe(
      wasmWorkerContentSecurityPolicy(),
    );
    for (const pathname of [
      "/",
      "/index.html",
      "/new-task",
      "/assets/index-Bj4E4Udc.js",
      "/assets/default-Bj4E4Udc.js",
      `${WORKER}.map`,
      "/reader-engine.wasm-worker-uJZoKUcY.js",
      "/other/reader-engine.wasm-worker-uJZoKUcY.js",
      "/assets/nested/reader-engine.wasm-worker-uJZoKUcY.js",
      "/assets/reader-engine.wasm-worker-.js",
      "/assets/%2e%2e%2fx.wasm-worker-a.js",
      "/assets/..%2Fx.wasm-worker-a.js",
      "/assets/../x.wasm-worker-a.js",
      "/assets/sub/../x.wasm-worker-a.js",
      "/assets/.wasm-worker-a.js",
      "/assets/x.wasm-worker-a.js?x=/",
    ]) {
      const policy = contentSecurityPolicyFor(pathname);
      expect({ pathname, policy }).toEqual({
        pathname,
        policy: strictContentSecurityPolicy(),
      });
      expect(policy).toContain("script-src 'self';");
    }
  });
});
