import { type RefObject, useLayoutEffect, useRef, useState } from "react";

type FoldedText = {
  ref: RefObject<HTMLParagraphElement | null>;
  unfolded: boolean;
  overflows: boolean;
  toggle: () => void;
};

export function useFoldedText(): FoldedText {
  const ref = useRef<HTMLParagraphElement>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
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
  }, [unfolded]);
  return {
    ref,
    unfolded,
    overflows,
    toggle: () => {
      setUnfolded(!unfolded);
    },
  };
}
