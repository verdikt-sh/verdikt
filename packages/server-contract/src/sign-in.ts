import { z } from "zod";

export const SIGN_IN_PATH = "/api/auth/sign-in/email";

export const DEVICE_NAME_HEADER = "x-verdikt-device-name";

export const APP_VERSION_HEADER = "x-verdikt-app-version";

export const DEVICE_NAME_MAX_LENGTH = 200;

export const APP_VERSION_MAX_LENGTH = 64;

export const signInRequestSchema = z.object({
  email: z.email(),
  password: z.string(),
});

export const signInResponseSchema = z.object({
  token: z.string(),
  user: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
  }),
});

export const SIGN_IN_REFUSED_CODE = "INVALID_EMAIL_OR_PASSWORD";

export const SIGN_IN_INVALID_EMAIL_CODE = "INVALID_EMAIL";

export type SignInRequest = z.infer<typeof signInRequestSchema>;

export type SignInResponse = z.infer<typeof signInResponseSchema>;
