// No Zod here: the backup job runs this without installing packages, and a package import would
// make Bun fetch it from npm at run time, unpinned (pinned by scripts/backup-workflow.test.ts).
import type { Json } from "../src/lib/json";

/** What one read of `/auth/v1/health` needs; injected so tests run without a network. */
export type AuthVersionDeps = {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
};

/** How hard to try before giving up (the nightly backup runs once; a blip shouldn't lose it). */
export type AuthVersionOptions = {
  attempts: number;
  timeoutMs: number;
  retryDelayMs: number;
};

/** Three tries, 10 s each, 2 s apart: under a minute even when Supabase doesn't answer. */
export const AUTH_VERSION_READ: AuthVersionOptions = {
  attempts: 3,
  timeoutMs: 10_000,
  retryDelayMs: 2_000,
};

// A plain release tag ("v2.199.0"), the form Supabase's Auth images are tagged with. Nothing else
// may reach the image tag the CLI builds from it.
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/** The `version` field of a health answer, when it is a release tag. */
function releaseVersion(body: Json): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const version = body.version;
  return typeof version === "string" && RELEASE_TAG.test(version)
    ? version
    : null;
}

const defaultDeps: AuthVersionDeps = {
  fetch: (input, init) => fetch(input, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** A status worth another try: the server's own errors and its rate limit. */
function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * The Auth (GoTrue) version a Supabase project runs, from `GET /auth/v1/health` with the public
 * key: the source `supabase link` itself reads before writing `supabase/.temp/gotrue-version`.
 * Server errors, timeouts and dropped connections are retried; a refused key or an answer without
 * a release tag fails at once.
 * @throws Error naming the status or the reason of the last try
 */
export async function readAuthVersion(
  project: { url: string; key: string },
  deps: AuthVersionDeps = defaultDeps,
  options: AuthVersionOptions = AUTH_VERSION_READ,
): Promise<string> {
  const url = `${project.url.replace(/\/+$/, "")}/auth/v1/health`;
  let last = "no try";
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    if (attempt > 1) {
      await deps.sleep(options.retryDelayMs);
    }
    let response: Response;
    try {
      response = await deps.fetch(url, {
        headers: { apikey: project.key },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch (error) {
      last = error instanceof Error ? error.name : "network error";
      continue;
    }
    if (response.ok) {
      const body: Json = await response.json();
      const version = releaseVersion(body);
      if (version === null) {
        throw new Error(
          "Auth answered without a release version (expected vX.Y.Z)",
        );
      }
      return version;
    }
    last = `HTTP ${response.status}`;
    if (!retryable(response.status)) {
      throw new Error(`Auth health check refused: ${last}`);
    }
  }
  throw new Error(
    `Auth health check failed after ${options.attempts} tries (last: ${last})`,
  );
}

if (import.meta.main) {
  const [url, key] = process.argv.slice(2);
  if (!url || !key) {
    process.stderr.write(
      "usage: bun scripts/auth-version.ts <project url> <public key>\n",
    );
    process.exit(2);
  }
  try {
    process.stdout.write(`${await readAuthVersion({ url, key })}\n`);
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : "Auth version unreadable"}\n`,
    );
    process.exit(1);
  }
}
