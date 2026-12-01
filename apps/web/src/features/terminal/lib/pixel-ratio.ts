export function watchPixelRatio(onChange: () => void): () => void {
  let seen = window.devicePixelRatio;
  let query: MediaQueryList | undefined;
  let frame = 0;
  const check = (): void => {
    if (window.devicePixelRatio === seen) {
      return;
    }
    seen = window.devicePixelRatio;
    watch();
    onChange();
  };
  const watch = (): void => {
    query?.removeEventListener("change", check);
    query = matchMedia(`(resolution: ${seen}dppx)`);
    query.addEventListener("change", check);
  };
  const checkOnceShown = (): void => {
    if (document.visibilityState === "visible") {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    }
  };
  watch();
  window.addEventListener("resize", check);
  document.addEventListener("visibilitychange", checkOnceShown);
  return () => {
    cancelAnimationFrame(frame);
    query?.removeEventListener("change", check);
    window.removeEventListener("resize", check);
    document.removeEventListener("visibilitychange", checkOnceShown);
  };
}
