const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function isLocalDatabaseUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Tests and seed scripts call this before touching a database, so they can
 * never write to production by accident.
 */
export function assertLocalDatabase(env: Record<string, string | undefined>): void {
  if (!isLocalDatabaseUrl(env.DATABASE_URL)) {
    throw new Error(
      "Refusing to run: DATABASE_URL is not a local database (127.0.0.1 / localhost).",
    );
  }
  if (env.DIRECT_URL !== undefined && !isLocalDatabaseUrl(env.DIRECT_URL)) {
    throw new Error(
      "Refusing to run: DIRECT_URL is not a local database (127.0.0.1 / localhost).",
    );
  }
}
