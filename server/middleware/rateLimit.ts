import type { Request, Response, NextFunction } from 'express';
import type { AuthRequest } from './auth.ts';

interface RateEntry {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const store = new Map<string, RateEntry>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const authReq = req as AuthRequest;
    const identity = authReq.user?.uid ?? req.ip ?? 'anonymous';
    const key = `${options.keyPrefix}:${identity}`;

    const entry = store.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < options.windowMs);

    if (entry.timestamps.length >= options.maxRequests) {
      const oldest = entry.timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((options.windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Muitas solicitações em pouco tempo. Aguarde alguns instantes e tente novamente.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    entry.timestamps.push(now);
    store.set(key, entry);

    if (store.size > 5000) {
      for (const [k, v] of store.entries()) {
        if (v.timestamps.every((ts) => now - ts >= options.windowMs)) {
          store.delete(k);
        }
      }
    }

    next();
  };
}
