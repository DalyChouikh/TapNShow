import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(".github/workflows/backup.yml", "utf8");

/** Value imports (not `import type`) of a file and, through relative paths, of what it imports. */
function valueImports(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) {
    return [];
  }
  seen.add(file);
  const source = readFileSync(file, "utf8");
  const specifiers = [
    // `[^;]` spans lines, so a multi-line import is one match.
    ...source.matchAll(/^import (?!type )[^;]*?from "([^"]+)";/gm),
  ].map((match) => match[1] ?? "");
  return specifiers.flatMap((specifier) =>
    specifier.startsWith(".")
      ? [
          specifier,
          ...valueImports(
            normalize(join(dirname(file), `${specifier}.ts`)),
            seen,
          ),
        ]
      : [specifier],
  );
}

describe("backup workflow", () => {
  it("runs only scripts that need no installed package (the job never runs bun install)", () => {
    const scripts = [
      ...workflow.matchAll(
        /bun "?(?:\$GITHUB_WORKSPACE\/)?(scripts\/[\w-]+\.ts)/g,
      ),
    ].map((match) => match[1] ?? "");
    expect(scripts).toContain("scripts/auth-version.ts");
    for (const script of new Set(scripts)) {
      const outside = valueImports(script).filter(
        (specifier) =>
          !specifier.startsWith("node:") && !specifier.startsWith("."),
      );
      // A bare import would make Bun fetch the package from npm at run time, unpinned, in the job
      // that holds the production database password.
      expect({ script, outside }).toEqual({ script, outside: [] });
    }
  });

  it("keeps row data out of the public run log when a restore fails", () => {
    const restores = workflow
      .split("\n")
      .filter((line) => line.includes('psql "$LOCAL"'));
    expect(restores.length).toBeGreaterThan(0);
    for (const line of restores) {
      expect(line).toContain("-v VERBOSITY=terse");
      expect(line).toContain("-v SHOW_CONTEXT=never");
    }
  });

  it("starts the throwaway stack with the Auth version the dump came from (#433)", () => {
    const dataDump = workflow.indexOf("-f dump/data.sql");
    const read = workflow.indexOf(
      'bun scripts/auth-version.ts "$SUPABASE_PROD_URL" "$SUPABASE_PROD_PUBLISHABLE_KEY" > dump/auth-version.txt',
    );
    const init = workflow.indexOf("supabase init --force");
    const pin = workflow.indexOf(
      'cp "$D/auth-version.txt" supabase/.temp/gotrue-version',
    );
    const start = workflow.indexOf("supabase start -x");
    // Read after the dump: if Supabase upgrades Auth meanwhile, the local stack is the newer one.
    expect(dataDump).toBeGreaterThan(-1);
    expect(read).toBeGreaterThan(dataDump);
    expect(init).toBeGreaterThan(-1);
    expect(pin).toBeGreaterThan(init);
    expect(start).toBeGreaterThan(pin);
  });

  it("stops before restoring when the local Auth isn't the dump's version", () => {
    const start = workflow.indexOf("supabase start -x");
    const check = workflow.indexOf(
      'bun "$GITHUB_WORKSPACE/scripts/auth-version.ts" "$LOCAL_API" "$LOCAL_KEY"',
    );
    const restore = workflow.indexOf('-f "$D/data.sql"');
    expect(check).toBeGreaterThan(start);
    expect(restore).toBeGreaterThan(check);
  });

  it("keeps the Auth version in the encrypted backup, for a restore", () => {
    const tar = workflow
      .split("\n")
      .find((line) => line.includes("tar -czf - -C dump"));
    expect(tar).toContain("auth-version.txt");
  });

  it("checks the restore against the dump's own rows, not a later count of production", () => {
    expect(workflow).not.toMatch(/psql "\$DB_URL"[^\n]*backup-counts\.sql/);
    expect(workflow).toContain(
      "bun scripts/dump-counts.ts dump dump/restored.txt",
    );
  });
});
