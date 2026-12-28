import { z } from "zod";

export const whoamiSchema = z.object({
  isAuthenticated: z.boolean(),
  userInfo: z.object({ email: z.string().nullish() }).nullish(),
});
