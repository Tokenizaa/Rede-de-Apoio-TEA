import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp, type AppOptions, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function loadAppletProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as { projectId?: string };
        if (parsed.projectId) return parsed.projectId;
      }
    } catch {
      // fallback to next candidate
    }
  }
  return 'gen-lang-client-0965770254';
}

function buildAdminOptions(): AppOptions {
  const projectId = loadAppletProjectId();

  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount) as ServiceAccount;
      return {
        credential: cert(parsed),
        projectId: parsed.projectId || projectId,
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET?.trim() || `${parsed.projectId || projectId}.firebasestorage.app`,
      };
    } catch (err) {
      console.warn('FIREBASE_SERVICE_ACCOUNT_JSON inválido; usando projectId padrão:', err instanceof Error ? err.message : err);
    }
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (clientEmail && privateKey && projectId) {
    return {
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      projectId,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET?.trim() || `${projectId}.firebasestorage.app`,
    };
  }

  return {
    projectId,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET?.trim() || `${projectId}.firebasestorage.app`,
  };
}

export const adminApp = getApps().length ? getApp() : initializeApp(buildAdminOptions());

export const adminAuth = getAuth(adminApp);
