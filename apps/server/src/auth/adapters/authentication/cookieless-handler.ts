export type WebHandler = (request: Request) => Promise<Response>;

const REQUEST_COOKIES = "cookie";

const SESSION_HEADER = "set-auth-token";

const REMOVED_RESPONSE_HEADERS = ["set-cookie", SESSION_HEADER];

const EXPOSED_HEADERS = "access-control-expose-headers";

export class CookielessHandler {
  public constructor(private readonly inner: WebHandler) {}

  public async handle(request: Request): Promise<Response> {
    request.headers.delete(REQUEST_COOKIES);
    const response = await this.inner(request);
    const headers = new Headers(response.headers);
    for (const name of REMOVED_RESPONSE_HEADERS) {
      headers.delete(name);
    }
    this.hideSessionHeader(headers);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  private hideSessionHeader(headers: Headers): void {
    const exposed = headers.get(EXPOSED_HEADERS);
    if (exposed === null) {
      return;
    }
    const kept = exposed
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "" && name.toLowerCase() !== SESSION_HEADER);
    if (kept.length === 0) {
      headers.delete(EXPOSED_HEADERS);
      return;
    }
    headers.set(EXPOSED_HEADERS, kept.join(", "));
  }
}
