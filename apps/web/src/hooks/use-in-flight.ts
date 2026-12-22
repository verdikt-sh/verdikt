import { useRef, useState } from "react";

type InFlight = {
  inFlight: boolean;
  begin: () => boolean;
  end: () => void;
};

export function useInFlight(): InFlight {
  const begun = useRef(false);
  const [inFlight, setInFlight] = useState(false);
  const begin = (): boolean => {
    if (begun.current) {
      return false;
    }
    begun.current = true;
    setInFlight(true);
    return true;
  };
  const end = (): void => {
    begun.current = false;
    setInFlight(false);
  };
  return { inFlight, begin, end };
}
