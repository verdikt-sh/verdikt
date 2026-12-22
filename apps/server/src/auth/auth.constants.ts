const SESSION_LIFETIME_DAYS = 90;

export const SESSION_LIFETIME_SECONDS = SESSION_LIFETIME_DAYS * 24 * 60 * 60;

export const SESSION_TOKEN_LENGTH = 32;

export const CREDENTIAL_PROVIDER_ID = "credential";

export const CLIENT_IP_HEADER = "x-verdikt-client-ip";

export const CREDENTIAL_VERSION_HEADER = "x-verdikt-credential-version";

export const AUTH_BASE_PATH = "/api/auth";

export const SIGN_IN_BODY_LIMIT_BYTES = 64 * 1024;
