import type { Request, Response } from 'express';
import { createApp } from '../server/app.ts';

const app = createApp();

/**
 * Vercel rewrites /api/:path* to this single function and passes the original
 * API path in __path. Restore the path before handing the request to Express,
 * so every existing /api/* route keeps its original URL and middleware.
 */
export default function handler(req: Request, res: Response) {
  const incomingUrl = new URL(req.url || '/', 'http://vercel.local');
  const rawPath = incomingUrl.searchParams.get('__path');

  if (!rawPath) {
    res.status(400).json({ error: 'Caminho da API não informado.' });
    return;
  }

  const segments = rawPath.split('/').filter(Boolean);
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === '.' || segment === '..' || segment.includes('\\'))
  ) {
    res.status(400).json({ error: 'Caminho da API inválido.' });
    return;
  }

  incomingUrl.searchParams.delete('__path');
  req.url = `/api/${segments.join('/')}${incomingUrl.search}`;
  return app(req, res);
}
