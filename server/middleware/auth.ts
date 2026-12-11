import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../../src/lib/firebase-admin.ts';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'olfnetto@gmail.com';

export type TokenVerifier = (token: string) => Promise<DecodedIdToken>;

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  isAdmin?: boolean;
}

let activeVerifier: TokenVerifier = (token: string) => adminAuth.verifyIdToken(token);

export function setTokenVerifierForTesting(verifier: TokenVerifier | null): void {
  activeVerifier = verifier ?? ((token: string) => adminAuth.verifyIdToken(token));
}

export async function verifyIdTokenString(token: string): Promise<DecodedIdToken> {
  return activeVerifier(token);
}

export function isVerifiedAdminToken(user?: DecodedIdToken): boolean {
  if (!user) return false;
  return Boolean(user.email_verified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação vazio.' });
    return;
  }

  try {
    const decoded = await activeVerifier(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Verifique seu e-mail para acessar este recurso.' });
      return;
    }
    req.user = decoded;
    req.isAdmin = isVerifiedAdminToken(decoded);
    next();
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  await requireAuth(req, res, () => {
    if (!req.isAdmin) {
      res.status(403).json({ error: 'Acesso restrito a administradores verificados.' });
      return;
    }
    next();
  });
};
