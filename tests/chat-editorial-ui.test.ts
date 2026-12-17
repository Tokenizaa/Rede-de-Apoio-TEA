import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

test('Chat remove botões e containers de reações com emojis sem deixar espaço residual', () => {
  const workspace = read('src/components/ChatWorkspace.tsx');
  const realtime = read('src/components/RealtimeChat.tsx');

  assert.doesNotMatch(workspace, /toggleMessageReaction/);
  assert.doesNotMatch(workspace, /Reagir com/);
  assert.doesNotMatch(realtime, /toggleMessageReaction/);
  assert.doesNotMatch(realtime, /Reagir com/);
});

test('Chat oferece exportação em PDF (completa ou por intervalo) e citações clicáveis para a Biblioteca', () => {
  const workspace = read('src/components/ChatWorkspace.tsx');
  const thread = read('src/components/WhatsAppAIThread.tsx');

  for (const src of [workspace, thread]) {
    assert.match(src, /Exportar PDF/);
    assert.match(src, /Conversa inteira/);
    assert.match(src, /Intervalo de mensagens/);
    assert.match(src, /onOpenContent/);
    assert.match(src, /citationIds/);
  }
});

test('Biblioteca expõe filtros completos, conteúdos relacionados e exportação individual e em lote', () => {
  const lib = read('src/components/KnowledgeLibrary.tsx');
  assert.match(lib, /INITIAL_EDITORIAL_CATALOG/);
  assert.match(lib, /Filtrar por agente/);
  assert.match(lib, /Filtrar por tema/);
  assert.match(lib, /Filtrar por categoria/);
  assert.match(lib, /exportSingleContentToPdf/);
  assert.match(lib, /exportBatchContentsToPdf/);
  assert.match(lib, /Conteúdos relacionados na Biblioteca/);
});

test('Painel administrativo contém Central Editorial com sincronização, auditoria e fluxo de aprovação', () => {
  const admin = read('src/components/AdminPanelView.tsx');
  assert.match(admin, /Central Editorial/);
  assert.match(admin, /Sincronizar catálogo \(57\)/);
  assert.match(admin, /Publicar agendados vencidos agora/);
  assert.match(admin, /Auditar calendário/);
  assert.match(admin, /generate-daily/);
  assert.match(admin, /isEditorialTransitionAllowed/);
});


test('respostas dos agentes preservam parágrafos, criam blocos legíveis e usam ícones contextuais', () => {
  const renderer = read('src/components/AssistantMessageContent.tsx');
  const agents = read('server/services/agents/specialistAgents.ts');
  const assistant = read('server/services/aiAssistant.ts');

  // Blank lines are now semantic boundaries; paragraphs are no longer merged into one line.
  assert.match(renderer, /if \(!line\) \{\s*flushParagraph\(\);\s*continue;/);
  assert.match(renderer, /paragraphLines\.join\(' '\)/);
  assert.match(renderer, /splitReadableParagraph/);
  assert.match(renderer, /sentences\.slice\(index, index \+ 2\)/);

  // Readability and visual hierarchy are enforced in the actual generation prompt and UI.
  assert.match(renderer, /text-\[17px\]/);
  assert.match(renderer, /headingIcon\(title\)/);
  assert.match(agents, /REGRAS INEGOCIÁVEIS DE CONVERSA, QUALIDADE E SEGURANÇA/);
  assert.match(agents, /NO MÁXIMO UMA pergunta objetiva/i);
  assert.match(agents, /0 a 3 ícones funcionais/);
  assert.match(assistant, /Separe os parágrafos com uma linha em branco/);
  assert.match(assistant, /NÚCLEO OPERACIONAL INTEGRAL|buildAgentDynamicDocBlock/);
});


test('Nova conversa com agente sempre cria um novo histórico e não reutiliza conversas anteriores', () => {
  const workspace = read('src/components/ChatWorkspace.tsx');
  const realtime = read('src/components/RealtimeChat.tsx');
  const workspaceStart = workspace.slice(
    workspace.indexOf('const startAgentConversation'),
    workspace.indexOf('const startDirect'),
  );
  const realtimeStart = realtime.slice(
    realtime.indexOf('const handleStartAIConversation'),
    realtime.indexOf('const handleStartDirect'),
  );

  assert.match(workspaceStart, /createUnifiedConversation\(/);
  assert.match(workspaceStart, /setActive\(\{ type: 'group', id: convId/);
  assert.doesNotMatch(workspaceStart, /conversations\.find|existingUnified/);

  assert.match(realtimeStart, /createAIConversation\(/);
  assert.match(realtimeStart, /setActiveConversation\(\{ type: 'ai', id: threadId/);
  assert.doesNotMatch(realtimeStart, /aiThreads\.find|existingGeneral|existingSpecialist/);
});
