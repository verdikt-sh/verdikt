import { useEffect, useState } from "react";

export function useHovered(element: HTMLElement | null): boolean {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (element === null) return;
    const enter = (): void => {
      setHovered(true);
    };
    const leave = (): void => {
      setHovered(false);
    };
    element.addEventListener("mouseenter", enter);
    element.addEventListener("mouseleave", leave);
    return () => {
      element.removeEventListener("mouseenter", enter);
      element.removeEventListener("mouseleave", leave);
      setHovered(false);
    };
  }, [element]);
  return hovered;
}
