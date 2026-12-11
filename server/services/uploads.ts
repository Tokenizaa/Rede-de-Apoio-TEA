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

export function saveValidatedBase64Upload(params: {
  base64Data: string;
  mimeType: string;
  originalName: string;
  uploadedByUid: string;
}): StoredUpload {
  const rule = ALLOWED_MIME_TYPES[params.mimeType];
  if (!rule) {
    throw new Error('Tipo de arquivo não permitido. Envie apenas JPG, PNG, WebP ou PDF.');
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
    mimeType: params.mimeType,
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
