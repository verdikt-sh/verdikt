let lastFocusEvent: boolean | undefined;

export function watchWindowFocus(listener: () => void): () => void {
  const focus = (): void => {
    lastFocusEvent = true;
    listener();
  };
  const blur = (): void => {
    lastFocusEvent = false;
    listener();
  };
  window.addEventListener("focus", focus);
  window.addEventListener("blur", blur);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener("focus", focus);
    window.removeEventListener("blur", blur);
    document.removeEventListener("visibilitychange", listener);
  };
}

export function windowFocused(): boolean {
  return (
    (lastFocusEvent ?? document.hasFocus()) &&
    document.visibilityState === "visible"
  );
}

function frameFocused(): boolean {
  return (
    document.activeElement instanceof HTMLIFrameElement &&
    document.hasFocus() &&
    document.visibilityState === "visible"
  );
}

function markUnfocused(): void {
  document.documentElement.toggleAttribute(
    "data-window-unfocused",
    !windowFocused() && !frameFocused(),
  );
}

export function stopMotionWhileUnfocused(): () => void {
  markUnfocused();
  return watchWindowFocus(markUnfocused);
}
