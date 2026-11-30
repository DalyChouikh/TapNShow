import { describe, expect, it, vi } from "vitest";
import { type AuthVersionDeps, readAuthVersion } from "./auth-version";

type Fetch = AuthVersionDeps["fetch"];

const project = { url: "https://abc.supabase.co/", key: "sb_publishable_x" };
const options = { attempts: 3, timeoutMs: 10_000, retryDelayMs: 2_000 };

function json(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function deps(fetch: Fetch) {
  return { fetch, sleep: vi.fn<AuthVersionDeps["sleep"]>(async () => {}) };
}

describe("readAuthVersion", () => {
  it("reads the version the project's Auth reports on /auth/v1/health, with the public key", async () => {
    const fetch = vi.fn<Fetch>(async () =>
      json(200, { version: "v2.199.0", name: "GoTrue" }),
    );

    await expect(readAuthVersion(project, deps(fetch), options)).resolves.toBe(
      "v2.199.0",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://abc.supabase.co/auth/v1/health");
    expect(new Headers(init?.headers).get("apikey")).toBe("sb_publishable_x");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["no v prefix", "2.199.0"],
    ["a word", "latest"],
    ["shell text", "v2.199.0; rm -rf /"],
    ["a pre-release", "v2.199.0-rc.1"],
    ["empty", ""],
  ])(
    "refuses a version that isn't a plain release tag (%s), without retrying",
    async (_label, version) => {
      const fetch = vi.fn<Fetch>(async () => json(200, { version }));

      await expect(
        readAuthVersion(project, deps(fetch), options),
      ).rejects.toThrow(/version/i);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("refuses an answer without a version", async () => {
    const fetch = vi.fn<Fetch>(async () => json(200, { name: "GoTrue" }));

    await expect(
      readAuthVersion(project, deps(fetch), options),
    ).rejects.toThrow(/version/i);
  });

  it("retries a server error or a dropped connection, waiting between tries", async () => {
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(json(503, {}))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(json(200, { version: "v2.199.0" }));
    const d = deps(fetch);

    await expect(readAuthVersion(project, d, options)).resolves.toBe(
      "v2.199.0",
    );
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(d.sleep).toHaveBeenCalledTimes(2);
    expect(d.sleep).toHaveBeenCalledWith(2_000);
  });

  it("retries a timeout and a 429, then gives up after the last try, naming what failed", async () => {
    const timeout = new DOMException(
      "The operation timed out.",
      "TimeoutError",
    );
    const fetch = vi
      .fn<Fetch>()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(json(429, {}))
      .mockResolvedValueOnce(json(502, {}));
    const d = deps(fetch);

    await expect(readAuthVersion(project, d, options)).rejects.toThrow(
      /3 tries.*502/,
    );
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(d.sleep).toHaveBeenCalledTimes(2);
  });

  it("stops at once on a refused key: another try can't fix it", async () => {
    const fetch = vi.fn<Fetch>(async () => json(401, {}));
    const d = deps(fetch);

    await expect(readAuthVersion(project, d, options)).rejects.toThrow(/401/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(d.sleep).not.toHaveBeenCalled();
  });
});
