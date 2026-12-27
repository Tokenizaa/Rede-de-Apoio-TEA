# Arquitetura Modular dos Agentes — Stella

Esta pasta complementa os 11 documentos aprofundados de 9 seções em `docs/agents/*.md` com uma camada modular inspirada em perfis operacionais (sem instalar dependências externas e sem processos em segundo plano).

## Estrutura de `stella/`
- `AGENTS.md` — Papel da coordenação, critérios de delegação, limites e contrato de saída.
- `SOUL.md` — Identidade, tom acolhedor e natural em português brasileiro e honestidade epistêmica.
- `HEARTBEAT.md` — Checklist operacional de revisão de colaboração executado sob demanda durante cada atendimento multidisciplinar (não é daemon/loop contínuo).
- `TOOLS.md` — Ferramentas e fontes reais autorizadas no runtime da plataforma Stella.
- `SKILLS/` — Guias especializados carregados dinamicamente conforme a complexidade do caso.

## Princípio Fundamental
Os 11 documentos originais em `docs/agents/*.md` permanecem preservados integralmente e continuam sendo carregados pelo `agentDocLoader.ts`.
