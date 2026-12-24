import { useLayoutEffect, useState } from "react";

export function useFold() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    if (element === null || unfolded) return;
    const measure = () => {
      setOverflows(element.scrollHeight > element.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resizes = new ResizeObserver(measure);
    resizes.observe(element);
    return () => {
      resizes.disconnect();
    };
  }, [element, unfolded]);
  return {
    setElement,
    unfolded,
    overflows,
    toggle: () => {
      setUnfolded(!unfolded);
    },
  };
}
