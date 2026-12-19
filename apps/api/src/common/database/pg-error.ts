interface PgErrorLike {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

/**
 * Drizzle can wrap the underlying node-postgres error in DrizzleQueryError.cause.
 * Walk the cause chain to find PostgreSQL error metadata deterministically.
 */
export function findPgError(error: unknown): PgErrorLike | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const candidate = current as PgErrorLike;
    if (typeof candidate.code === 'string') {
      return candidate;
    }
    current = candidate.cause;
  }
  return null;
}

export function isPgUniqueViolation(error: unknown, constraint?: string): boolean {
  const pgError = findPgError(error);
  if (!pgError || pgError.code !== '23505') return false;
  if (!constraint) return true;
  return pgError.constraint === constraint;
}
