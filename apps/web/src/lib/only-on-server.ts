export type OnlyOnServer = {
  count: number;
  bytes: number;
  isComingBack: boolean;
  bringBack: () => void;
};
