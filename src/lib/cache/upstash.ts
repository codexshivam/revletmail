import { Redis } from '@upstash/redis';
import crypto from 'crypto';

export const cache = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

export const isUpstashConfigured = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);

export function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
}

export async function getCached<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl: number
): Promise<T> {
  if (!isUpstashConfigured) {
    return fetcher();
  }
  try {
    const cached = await cache.get<T>(key);
    if (cached !== null && cached !== undefined) {
      return typeof cached === 'string' ? (JSON.parse(cached) as T) : cached;
    }
  } catch {
    // Fall through to fetcher on cache error
  }
  const data = await fetcher();
  try {
    if (data !== null && data !== undefined) {
      await cache.set(key, data, { ex: Math.floor(ttl) });
    }
  } catch {
    // Non-fatal cache write error
  }
  return data;
}

// In-memory fallback store for rate limiting when Upstash is not configured (bounded).
const MEMORY_STORE_MAX_ENTRIES = 10_000;
const memoryStore = new Map<string, { count: number; resetAt: number }>();

export async function enforceRateLimit(params: {
  key: string;
  limit: number;
  windowSec: number;
  bucket?: string;
}): Promise<{
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
  resetAt: number;
}> {
  const { key, limit, windowSec, bucket = 'general' } = params;
  const hashedKey = hashKey(`${bucket}:${key}`);
  const redisKey = `ratelimit:${hashedKey}`;
  const resetAt = Date.now() + windowSec * 1000;

  if (!isUpstashConfigured) {
    // In-memory fallback: simple sliding-window counter per bucket+key with bounded eviction.
    const now = Date.now();
    if (memoryStore.size >= MEMORY_STORE_MAX_ENTRIES) {
      for (const [k, v] of memoryStore) {
        if (now >= v.resetAt) memoryStore.delete(k);
        if (memoryStore.size < MEMORY_STORE_MAX_ENTRIES) break;
      }
      if (memoryStore.size >= MEMORY_STORE_MAX_ENTRIES) {
        const oldestKey = memoryStore.keys().next().value;
        if (oldestKey) memoryStore.delete(oldestKey);
      }
    }
    let entry = memoryStore.get(redisKey);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt };
      memoryStore.set(redisKey, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, limit - entry.count);
    const retryAfterSec = Math.max(0, Math.ceil((entry.resetAt - now) / 1000));
    return {
      allowed: entry.count <= limit,
      limit,
      remaining,
      retryAfterSec,
      resetAt,
    };
  }

  const [count, ttl] = await cache.eval<[number], [number, number]>(
    `local count = redis.call('INCR', KEYS[1])
     local ttl = redis.call('TTL', KEYS[1])
     if ttl < 0 then
       redis.call('EXPIRE', KEYS[1], ARGV[1])
       ttl = tonumber(ARGV[1])
     end
     return {count, ttl}`,
    [redisKey], [windowSec],
  );
  // Upstash TTL returns seconds; do not divide by 1000.
  const retryAfterSec = ttl !== null ? Math.max(0, ttl) : windowSec;

  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    retryAfterSec,
    resetAt: Date.now() + retryAfterSec * 1000,
  };
}
