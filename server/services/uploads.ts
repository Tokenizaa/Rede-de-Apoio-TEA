import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const BASE_UPLOAD_ROOT = process.env.VERCEL ? '/tmp/rede-apoio-tea' : process.cwd();
const UPLOAD_DIR = path.resolve(BASE_UPLOAD_ROOT, '.uploads');
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_MIME_TYPES: Record<string, { ext: string; magic: (buf: Buffer) => boolean }> = {
  'image/jpeg': {
    ext: '.jpg',
    magic: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  'image/png': {
    ext: '.png',
    magic: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
  'image/webp': {
    ext: '.webp',
    magic: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  'application/pdf': {
    ext: '.pdf',
    magic: (buf) => buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF',
  },
  'audio/webm': {
    ext: '.webm',
    magic: (buf) => buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3,
  },
  'audio/ogg': {
    ext: '.ogg',
    magic: (buf) => buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS',
  },
  'audio/mp4': {
    ext: '.m4a',
    magic: (buf) => buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp',
  },
  'audio/m4a': {
    ext: '.m4a',
    magic: (buf) => buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp',
  },
  'audio/x-m4a': {
    ext: '.m4a',
    magic: (buf) => buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp',
  },
  'audio/wav': {
    ext: '.wav',
    magic: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE',
  },
  'audio/wave': {
    ext: '.wav',
    magic: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE',
  },
  'audio/mpeg': {
    ext: '.mp3',
    magic: (buf) =>
      buf.length >= 3 &&
      (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)),
  },
  'audio/mp3': {
    ext: '.mp3',
    magic: (buf) =>
      buf.length >= 3 &&
      (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)),
  },
};

export interface StoredUpload {
  id: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  uploadedByUid: string;
  createdAt: string;
}

const uploadRegistry = new Map<string, StoredUpload>();

function ensureUploadDir(): void {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

export function normalizeUploadMimeType(rawMimeType: string): string {
  return rawMimeType.split(';')[0].trim().toLowerCase();
}

export function saveValidatedBase64Upload(params: {
  base64Data: string;
  mimeType: string;
  originalName: string;
  uploadedByUid: string;
}): StoredUpload {
  const normalizedMime = normalizeUploadMimeType(params.mimeType);
  const rule = ALLOWED_MIME_TYPES[normalizedMime];
  if (!rule) {
    throw new Error('Tipo de arquivo não permitido. Envie JPG, PNG, WebP, PDF ou áudio (WebM, OGG, M4A, WAV, MP3).');
  }

  const cleanedBase64 = params.base64Data.replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanedBase64, 'base64');

  if (buffer.length === 0 || buffer.length > MAX_FILE_BYTES) {
    throw new Error('Arquivo vazio ou maior que o limite permitido de 5 MB.');
  }

  if (!rule.magic(buffer)) {
    throw new Error('Assinatura binária do arquivo incompatível com o tipo declarado.');
  }

  ensureUploadDir();
  const id = crypto.randomUUID().replace(/-/g, '');
  const fileName = `${id}${rule.ext}`;
  const targetPath = path.resolve(UPLOAD_DIR, fileName);
  const metaPath = path.resolve(UPLOAD_DIR, `${id}.meta.json`);

  if (!targetPath.startsWith(UPLOAD_DIR + path.sep) || !metaPath.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Caminho de arquivo inválido.');
  }

  const safeOriginalName =
    path.basename(params.originalName).replace(/[^a-zA-Z0-9._\- ]/g, '_').slice(0, 120) || fileName;
  const record: StoredUpload = {
    id,
    fileName,
    originalName: safeOriginalName,
    mimeType: normalizedMime,
    sizeBytes: buffer.length,
    url: `/api/uploads/${id}`,
    uploadedByUid: params.uploadedByUid,
    createdAt: new Date().toISOString(),
  };

  fs.writeFileSync(targetPath, buffer);
  fs.writeFileSync(metaPath, JSON.stringify(record), 'utf-8');
  uploadRegistry.set(id, record);
  return record;
}

export function resolveSafeUpload(id: string): { meta: StoredUpload; filePath: string } | null {
  if (!/^[a-zA-Z0-9]+$/.test(id)) {
    return null;
  }

  let meta = uploadRegistry.get(id);
  if (!meta) {
    const metaPath = path.resolve(UPLOAD_DIR, `${id}.meta.json`);
    if (metaPath.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredUpload;
        uploadRegistry.set(id, meta);
      } catch {
        return null;
      }
    }
  }
  if (!meta) return null;

  const filePath = path.resolve(UPLOAD_DIR, meta.fileName);
  if (!filePath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(filePath)) {
    return null;
  }
  return { meta, filePath };
}

export function removeUploadArtifacts(id: string): void {
  if (!/^[a-zA-Z0-9]+$/.test(id)) return;
  const meta = uploadRegistry.get(id);
  uploadRegistry.delete(id);
  const metaPath = path.resolve(UPLOAD_DIR, `${id}.meta.json`);
  if (metaPath.startsWith(UPLOAD_DIR + path.sep)) {
    fs.rmSync(metaPath, { force: true });
  }
  if (meta) {
    const filePath = path.resolve(UPLOAD_DIR, meta.fileName);
    if (filePath.startsWith(UPLOAD_DIR + path.sep)) {
      fs.rmSync(filePath, { force: true });
    }
  }
}

export function clearUploadRegistryForTesting(): void {
  uploadRegistry.clear();
}


/**
 * Firebase Storage REST adapter for Vercel. It forwards the already-verified
 * Firebase ID token so Storage Rules authorize the upload/download without
 * requiring a service-account private key in Vercel.
 */
const DEFAULT_FIREBASE_STORAGE_BUCKET = 'gen-lang-client-0965770254.firebasestorage.app';

function firebaseStorageObjectUrl(bucket: string, objectPath: string, upload = false): string {
  const base = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o`;
  return upload
    ? `${base}?uploadType=media&name=${encodeURIComponent(objectPath)}`
    : `${base}/${encodeURIComponent(objectPath)}?alt=media`;
}

async function uploadFirebaseStorageObject(
  bucket: string,
  objectPath: string,
  body: Uint8Array,
  mimeType: string,
  authToken: string,
  fetcher: typeof fetch,
): Promise<void> {
  if (!/^Bearer\s+\S+$/i.test(authToken)) {
    throw new Error('Token Firebase ausente para armazenar o anexo.');
  }
  const response = await fetcher(firebaseStorageObjectUrl(bucket, objectPath, true), {
    method: 'POST',
    headers: {
      Authorization: authToken,
      'Content-Type': mimeType,
    },
    body: new Uint8Array(body).buffer as ArrayBuffer,
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 240);
    throw new Error(`Firebase Storage recusou o upload (HTTP ${response.status}). ${detail}`.trim());
  }
}

export async function saveValidatedBase64UploadToStorage(params: {
  base64Data: string;
  mimeType: string;
  originalName: string;
  uploadedByUid: string;
  authToken: string;
}, fetcher: typeof fetch = fetch): Promise<StoredUpload> {
  const localRecord = saveValidatedBase64Upload(params);
  const local = resolveSafeUpload(localRecord.id);
  if (!local) {
    removeUploadArtifacts(localRecord.id);
    throw new Error('Não foi possível preparar o arquivo para armazenamento.');
  }

  try {
    const bucket = process.env.FIREBASE_STORAGE_BUCKET?.trim() || DEFAULT_FIREBASE_STORAGE_BUCKET;
    const objectPath = `chat-uploads/${localRecord.id}/${localRecord.fileName}`;
    const metadataPath = `chat-uploads/${localRecord.id}/metadata.json`;
    const fileBytes = fs.readFileSync(local.filePath);
    await uploadFirebaseStorageObject(bucket, objectPath, fileBytes, localRecord.mimeType, params.authToken, fetcher);
    const metadata = Buffer.from(JSON.stringify({ ...localRecord, storagePath: objectPath }), 'utf-8');
    await uploadFirebaseStorageObject(bucket, metadataPath, metadata, 'application/json', params.authToken, fetcher);
    return localRecord;
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `Falha ao salvar o arquivo no Firebase Storage: ${error.message}`
        : 'Falha ao salvar o arquivo no Firebase Storage.',
    );
  } finally {
    removeUploadArtifacts(localRecord.id);
  }
}

export async function readStoredUploadFromStorage(
  id: string,
  authToken: string,
  fetcher: typeof fetch = fetch,
): Promise<{ meta: StoredUpload; buffer: Buffer } | null> {
  if (!/^[a-zA-Z0-9]+$/.test(id)) return null;
  if (!/^Bearer\\s+\\S+$/i.test(authToken)) {
    throw new Error('Token Firebase ausente para carregar o anexo.');
  }

  const bucket = process.env.FIREBASE_STORAGE_BUCKET?.trim() || DEFAULT_FIREBASE_STORAGE_BUCKET;
  const metadataPath = `chat-uploads/${id}/metadata.json`;
  const metadataResponse = await fetcher(firebaseStorageObjectUrl(bucket, metadataPath), {
    headers: { Authorization: authToken },
  });
  if (metadataResponse.status === 404) return null;
  if (!metadataResponse.ok) {
    throw new Error(`Firebase Storage não conseguiu carregar os dados do anexo (HTTP ${metadataResponse.status}).`);
  }

  const parsed = await metadataResponse.json() as StoredUpload & { storagePath?: string };
  if (!parsed.storagePath || !parsed.storagePath.startsWith(`chat-uploads/${id}/`)) return null;

  const fileResponse = await fetcher(firebaseStorageObjectUrl(bucket, parsed.storagePath), {
    headers: { Authorization: authToken },
  });
  if (fileResponse.status === 404) return null;
  if (!fileResponse.ok) {
    throw new Error(`Firebase Storage não conseguiu carregar o arquivo (HTTP ${fileResponse.status}).`);
  }

  const buffer = Buffer.from(await fileResponse.arrayBuffer());
  const { storagePath: _storagePath, ...meta } = parsed;
  return { meta, buffer };
}
