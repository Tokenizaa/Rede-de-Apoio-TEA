import type { Application, Request, Response } from 'express';
import { createApp } from '../server/app.ts';

let app: Application | undefined;

/**
 * Vercel bundles the TypeScript server entrypoint with this function.
 * Keep the import static so the build traces and compiles server/app.ts
 * instead of attempting to load a .ts file from the deployed filesystem.
 */
export default async function handler(req: Request, res: Response) {
  try {
    if (!app) {
      app = createApp();
    }

    const incomingUrl = new URL(req.url || '/', 'http://vercel.local');
    const rawPath = incomingUrl.searchParams.get('__path');

    if (!rawPath) {
      res.status(400).json({ error: 'Caminho da API não informado.' });
      return;
    }

    const segments = rawPath.split('/').filter(Boolean);
    if (
      segments.length === 0 ||
      segments.some((segment) => segment === '.' || segment === '..' || segment.includes('\\\\'))
    ) {
      res.status(400).json({ error: 'Caminho da API inválido.' });
      return;
    }

    incomingUrl.searchParams.delete('__path');
    req.url = `/api/${segments.join('/')}${incomingUrl.search}`;
    return app(req, res);
  } catch (error) {
    console.error('[api] Falha ao inicializar ou executar a API:', error);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'O serviço do chat encontrou uma falha interna ao iniciar a API. Tente novamente em instantes.',
        code: 'API_RUNTIME_FAILURE',
      });
    }
  }
}
