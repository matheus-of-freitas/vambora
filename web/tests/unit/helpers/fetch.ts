import { type Mock, vi } from "vitest";

type Handler = (request: Request) => Response | Promise<Response>;

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Stub global fetch; every call receives a normalized `Request`. */
export const mockFetch = (handler: Handler = () => json([])): Mock<Handler> => {
  const mock = vi.fn<Handler>(handler);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    mock(input instanceof Request ? input : new Request(input, init)),
  );
  return mock;
};

/** The URL of the n-th intercepted request. */
export const requestUrl = (mock: Mock<Handler>, n = 0): URL => {
  const request = mock.mock.calls[n]?.[0];
  if (!request) throw new Error(`no fetch call #${n}`);
  return new URL(request.url);
};
