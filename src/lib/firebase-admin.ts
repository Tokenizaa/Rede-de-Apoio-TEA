import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp, type AppOptions, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadAppletConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../firebase-applet-config.json'),
  ];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as FirebaseAppletConfig;
      }
    } catch (error) {
      console.error('[firebase-admin] Não foi possível ler firebase-applet-config.json:', error);
    }
  }

  return {};
}

const appletConfig = loadAppletConfig();
const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  || appletConfig.projectId
  || 'gen-lang-client-0965770254';
const firestoreDatabaseId = process.env.FIRESTORE_DATABASE_ID?.trim()
  || appletConfig.firestoreDatabaseId
  || '(default)';

function buildAdminOptions(): AppOptions {
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount) as ServiceAccount;
      return {
        credential: cert(parsed),
        projectId: parsed.projectId || projectId,
      };
    } catch (error) {
      // Fail explicitly. Falling back to ADC hides a broken production credential
      // and causes unrelated-looking failures later in Firestore operations.
      throw new Error(
        `FIREBASE_SERVICE_ACCOUNT_JSON inválido: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\\\n/g, '\n').trim();
  if (clientEmail && privateKey) {
    return {
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId,
    };
  }

  // ADC is intentionally retained for local development and supported runtimes.
  return { projectId };
}

const adminApp = getApps().length ? getApp() : initializeApp(buildAdminOptions());

export const adminAuth = getAuth(adminApp);

// The web client uses the named Firestore database from firebase-applet-config.json.
// Admin SDK must target that same database; getFirestore(app) alone silently selects
// "(default)", which returns NOT_FOUND when only the named database exists.
export const adminDb = getFirestore(adminApp, firestoreDatabaseId);
