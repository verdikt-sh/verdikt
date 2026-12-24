import { type RefObject, useEffect } from "react";

export function useSingleEnter(form: RefObject<HTMLFormElement | null>): void {
  useEffect(() => {
    const { current } = form;
    const dropRepeated = (event: KeyboardEvent): void => {
      if (
        event.key === "Enter" &&
        event.repeat &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
      }
    };
    current?.addEventListener("keydown", dropRepeated);
    return () => {
      current?.removeEventListener("keydown", dropRepeated);
    };
  }, [form]);
}
