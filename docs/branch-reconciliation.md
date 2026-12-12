# Reconciliação das branches — Rede de Apoio TEA

Data da auditoria: 2026-12-12  
Base de integração: `main` em `071c9705eedaae58e153ba6e1a4fae2eafa33a19`  
Branch de trabalho: `dev/reconcile-all-branches`

## Regra de integração

A `main` é a referência funcional atual. Nenhuma branch deve ser mesclada apenas por possuir commits exclusivos. As implementações foram comparadas com os arquivos atuais da `main`; mudanças antigas ou inferiores não devem substituir versões mais recentes. Nenhuma branch original foi apagada ou reescrita nesta etapa.

## Resultado por branch

| Branch | Resultado da comparação | Decisão |
|---|---|---|
| `dev/qa-auditoria-completa` | 0 commits à frente e 1 atrás; o commit de auditoria já é ancestral da main. | Já incorporada. Não mesclar novamente. |
| `feat/chat-whatsapp-experience` | 20 commits exclusivos em histórico divergente. | Não mesclar o componente antigo: a `main` já possui uma implementação de chat substancialmente mais completa, com inbox unificada, threads de IA, grupos, conversas diretas, seleção de agentes, tratamento de respostas da API e controles adicionais. A rota `/api/ai/group-chat` também existe na main. Reaproveitar apenas requisitos ainda não atendidos após QA funcional. |
| `feat/group-chat-ai-participants` | 21 commits exclusivos; os arquivos centrais `RealtimeChat.tsx` e `server/app.ts` examinados têm os mesmos blobs da branch `feat/chat-whatsapp-experience`. | Duplicata funcional/histórica da frente anterior no conjunto examinado. Não mesclar em paralelo nem substituir a versão atual da main. |
| `feat/agent-identities-dialogue` | 17 commits exclusivos em histórico divergente. | Os documentos `docs/agents/README.md` e `helena-coordenacao.md` examinados têm blobs idênticos aos da main; os perfis de agentes também já existem na documentação atual. As implementações de `specialistAgents.ts` e `aiAssistant.ts` são versões anteriores às da main. Não mesclar por cima. |
| `feature/specialized-support-agents` | 9 commits exclusivos. | A implementação de agentes e do assistente é anterior e menos completa que a atual da main. O workflow dessa branch é inferior ao workflow atual. Não mesclar por cima. |
| `feature/agent-content-generation` | 1 commit exclusivo, adicionando `.claude/settings.local.json`. | Não incorporar permissões locais de uma máquina/agente ao repositório compartilhado. Revisar manualmente apenas se houver necessidade de uma política de permissões versionada e segura. |
| `fix/firebase-admin-jose-compat` | 6 commits exclusivos. | A correção relevante `overrides.jwks-rsa.jose=4.15.9` já está na main. O workflow examinado também tem o mesmo blob da main. O `package.json` da branch é antigo e perderia scripts dos emuladores, dependências e versões atuais; não mesclar. |
| `fix/vercel-api-catchall` | 2 commits exclusivos. | Solução antiga com catch-all. A main usa `api/index.ts` com restauração do caminho, inicialização protegida, tratamento de erro e `includeFiles`. Não mesclar. |
| `fix/vercel-api-nested-paths` | 3 commits exclusivos. | A main já usa o mesmo padrão de rewrite e handler, com tratamento de erro e configuração de arquivos mais completa. A versão da branch é anterior. Não mesclar. |

## Pontos funcionais a validar antes de homologar

1. Confirmar em execução real que a interface atual mantém pessoas e agentes na mesma conversa, sem abrir uma página separada para IA.
2. Confirmar no Firestore que mensagens humanas e respostas de agentes persistem no mesmo histórico esperado e respeitam membros/regras de acesso.
3. Validar em desktop e mobile a experiência de chat, navegação, anexos, notificações, estados vazios e retorno à lista.
4. Executar lint, testes automatizados, build e testes E2E com os emuladores Firebase.
5. Validar deploy preview e endpoints da API na Vercel.

## Limites desta auditoria

Esta reconciliação foi feita por comparação de refs e conteúdo de arquivos no GitHub. Ela não comprova execução dos testes, comportamento em produção, regras efetivas do Firebase em ambiente real ou homologação visual. Nenhuma alteração de código de produto, regra Firestore, branch original ou `main` foi realizada nesta etapa.

## Próxima etapa

Usar esta branch como trilha de integração e executar a bateria de validação. Só depois de evidência de testes e aprovação explícita, abrir/mesclar a integração na `main`. Branches antigas devem permanecer preservadas até a homologação e a decisão explícita de arquivamento/remoção.
