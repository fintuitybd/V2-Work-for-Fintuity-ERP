import type { Pool } from 'pg';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Database-backed fixed-window limiter. Uses a single atomic INSERT ... ON CONFLICT DO UPDATE
 * statement so concurrent first hits on a new bucket key can never race with a 23505 duplicate key.
 */
export async function consumeRateLimit(
  pool: Pool,
  bucketKey: string,
  limit: number,
  windowSeconds: number,
  lockSeconds = windowSeconds,
): Promise<RateLimitResult> {
  const now = new Date();
  const result = await pool.query<{
    counter: number;
    locked_until: Date | null;
  }>(
    `INSERT INTO rate_limit_counters (bucket_key, window_started_at, counter, locked_until, updated_at)
     VALUES (
       $1,
       $2::timestamptz,
       1,
       CASE WHEN 1 > $3::integer THEN $2::timestamptz + make_interval(secs => $5::double precision) ELSE NULL END,
       $2::timestamptz
     )
     ON CONFLICT (bucket_key) DO UPDATE
     SET window_started_at = CASE
           WHEN rate_limit_counters.locked_until IS NOT NULL AND rate_limit_counters.locked_until > $2::timestamptz
             THEN rate_limit_counters.window_started_at
           WHEN EXTRACT(EPOCH FROM ($2::timestamptz - rate_limit_counters.window_started_at)) >= $4::double precision
             THEN $2::timestamptz
           ELSE rate_limit_counters.window_started_at
         END,
         counter = CASE
           WHEN rate_limit_counters.locked_until IS NOT NULL AND rate_limit_counters.locked_until > $2::timestamptz
             THEN rate_limit_counters.counter
           WHEN EXTRACT(EPOCH FROM ($2::timestamptz - rate_limit_counters.window_started_at)) >= $4::double precision
             THEN 1
           ELSE rate_limit_counters.counter + 1
         END,
         locked_until = CASE
           WHEN rate_limit_counters.locked_until IS NOT NULL AND rate_limit_counters.locked_until > $2::timestamptz
             THEN rate_limit_counters.locked_until
           WHEN EXTRACT(EPOCH FROM ($2::timestamptz - rate_limit_counters.window_started_at)) >= $4::double precision
             THEN CASE WHEN 1 > $3::integer THEN $2::timestamptz + make_interval(secs => $5::double precision) ELSE NULL END
           WHEN rate_limit_counters.counter + 1 > $3::integer
             THEN $2::timestamptz + make_interval(secs => $5::double precision)
           ELSE NULL
         END,
         updated_at = $2::timestamptz
     RETURNING counter, locked_until`,
    [bucketKey, now, limit, windowSeconds, lockSeconds],
  );

  const row = result.rows[0]!;
  if (row.locked_until && row.locked_until.getTime() > now.getTime()) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((row.locked_until.getTime() - now.getTime()) / 1000)),
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, limit - row.counter),
    retryAfterSeconds: 0,
  };
}

export async function clearRateLimit(pool: Pool, bucketKey: string): Promise<void> {
  await pool.query('DELETE FROM rate_limit_counters WHERE bucket_key = $1', [bucketKey]);
}
