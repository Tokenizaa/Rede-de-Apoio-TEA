import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { createApp } from '../server/app.ts';
import { setTokenVerifierForTesting } from '../server/middleware/auth.ts';
import { RagEngine } from '../server/services/rag/RagEngine.ts';
import {
  auditEditorialCatalog,
  INITIAL_EDITORIAL_CATALOG,
  isEditorialTransitionAllowed,
  resolveEffectiveEditorialStatus,
} from '../shared/editorialCatalog.ts';

function resolveLocalAssetPath(urlPath: string): string {
  if (urlPath.startsWith('/editorial-covers/')) {
    return path.resolve(process.cwd(), 'public', urlPath.replace(/^\//, ''));
  }
  return path.resolve(process.cwd(), urlPath.replace(/^\//, ''));
}

test('Catálogo editorial possui 57 conteúdos válidos ao longo de 19 dias sem duplicidades', () => {
  const report = auditEditorialCatalog(INITIAL_EDITORIAL_CATALOG);
  assert.equal(report.ok, true, `Erros na auditoria: ${report.errors.join('; ')}`);
  assert.equal(report.totalCount, 57);
  assert.equal(report.expectedCount, 57);
  assert.equal(report.daysCount, 19);

  for (const item of INITIAL_EDITORIAL_CATALOG) {
    assert.ok(fs.existsSync(resolveLocalAssetPath(item.imageUrl)), `Imagem ausente: ${item.imageUrl}`);
    assert.ok(
      fs.existsSync(resolveLocalAssetPath(item.expandedImageUrl)),
      `Imagem expandida ausente: ${item.expandedImageUrl}`,
    );
  }
});

test('Agendamento editorial respeita horário de Brasília (09:00, 13:00, 18:00) e trava validação sensível', () => {
  const day14Items = INITIAL_EDITORIAL_CATALOG.filter((item) => item.calendarDay === 14);
  assert.equal(day14Items.length, 3);

  const item09 = day14Items.find((i) => i.scheduleSlot === '09:00')!;
  const item13 = day14Items.find((i) => i.scheduleSlot === '13:00')!;
  const item18 = day14Items.find((i) => i.scheduleSlot === '18:00')!;

  const at0830 = new Date('2026-12-14T08:30:00-03:00');
  const at1500 = new Date('2026-12-14T15:00:00-03:00');
  const at1830 = new Date('2026-12-14T18:30:00-03:00');

  assert.equal(resolveEffectiveEditorialStatus({ ...item09, status: 'scheduled' }, at0830), 'scheduled');
  assert.equal(resolveEffectiveEditorialStatus({ ...item09, status: 'scheduled' }, at1500), 'published');
  assert.equal(resolveEffectiveEditorialStatus({ ...item13, status: 'scheduled' }, at1500), 'published');
  assert.equal(resolveEffectiveEditorialStatus({ ...item18, status: 'scheduled' }, at1500), 'scheduled');
  assert.equal(resolveEffectiveEditorialStatus({ ...item18, status: 'scheduled' }, at1830), 'published');

  const blocked = isEditorialTransitionAllowed('approved', 'published', {
    requiresEditorialValidation: true,
    validationStatus: 'pending',
    sourceName: 'Ministério da Saúde',
    references: ['Linha de Cuidado TEA'],
  });
  assert.equal(blocked.allowed, false);

  const allowed = isEditorialTransitionAllowed('approved', 'published', {
    requiresEditorialValidation: true,
    validationStatus: 'validated',
    sourceName: 'Ministério da Saúde',
    references: ['Linha de Cuidado TEA'],
  });
  assert.equal(allowed.allowed, true);
});

test('RagEngine sincroniza conteúdos publicados e remove materiais arquivados ou desatualizados', async () => {
  const rag = new RagEngine();
  const publishedSample = INITIAL_EDITORIAL_CATALOG[0];
  const syncRes = rag.syncPublishedCatalog(
    [
      publishedSample,
      { ...INITIAL_EDITORIAL_CATALOG[1], status: 'archived', isOutdated: true },
    ],
    new Date('2026-12-14T15:00:00-03:00'),
  );
  assert.ok(syncRes.added >= 1);

  const beforeSearch = await rag.search(publishedSample.title, 4);
  assert.ok(beforeSearch.citations.some((c) => c.docId === publishedSample.id));

  const removed = rag.removeDocument(publishedSample.id);
  assert.equal(removed, true);
  const afterSearch = await rag.search(publishedSample.title, 4);
  assert.equal(afterSearch.citations.some((c) => c.docId === publishedSample.id), false);
});

test('Endpoints /api/editorial/* protegem rotas administrativas contra usuários comuns', async () => {
  setTokenVerifierForTesting(async (token: string) => {
    if (token === 'admin-token') {
      return {
        uid: 'admin-1',
        email: 'olfnetto@gmail.com',
        email_verified: true,
        role: 'admin',
      } as unknown as DecodedIdToken;
    }
    return {
      uid: 'user-1',
      email: 'familia@rede-tea.test',
      email_verified: true,
      role: 'caregiver',
    } as unknown as DecodedIdToken;
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const unauth = await fetch(`${baseUrl}/api/editorial/catalog`);
    assert.equal(unauth.status, 401);

    const userCatalog = await fetch(`${baseUrl}/api/editorial/catalog`, {
      headers: { Authorization: 'Bearer user-token' },
    });
    assert.equal(userCatalog.status, 200);
    const userPayload = (await userCatalog.json()) as { items: unknown[] };
    assert.ok(Array.isArray(userPayload.items));
    assert.ok(userPayload.items.length >= 40);

    const forbiddenAudit = await fetch(`${baseUrl}/api/editorial/audit`, {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
    });
    assert.equal(forbiddenAudit.status, 403);

    const adminAudit = await fetch(`${baseUrl}/api/editorial/audit`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
    });
    assert.equal(adminAudit.status, 200);
    const auditBody = (await adminAudit.json()) as { ok: boolean; totalCount: number };
    assert.equal(auditBody.ok, true);
    assert.equal(auditBody.totalCount, 57);
  } finally {
    setTokenVerifierForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
