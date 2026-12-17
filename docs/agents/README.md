# Equipe de Agentes Especializados — Rede de Apoio TEA (Stella)

A Rede de Apoio TEA utiliza uma equipe multidisciplinar de **11 agentes de IA fictícios**, coordenados por **Stella**. Os nomes, avatares e perfis identificam agentes de software especializados; **não representam profissionais humanos** e não substituem atendimento médico, psicológico, fonoaudiológico, pedagógico, socioassistencial ou jurídico.

---

## 1. Composição oficial da equipe (11 agentes)

| # | Nome | ID Canônico | Especialidade Principal | Documento Individual |
|---|---|---|---|---|
| 1 | **Stella** | `orientacao-geral` / `stella` *(legado: `helena`)* | Coordenação, acolhimento inicial e orientação geral | [helena-coordenacao.md](./helena-coordenacao.md) |
| 2 | **Marina** | `direitos-legislacao` | Direitos, legislação brasileira e caminhos administrativos | [marina-direitos.md](./marina-direitos.md) |
| 3 | **Rafael** | `educacao-inclusiva` | Educação inclusiva, PEI, AEE e diálogo família-escola | [rafael-educacao.md](./rafael-educacao.md) |
| 4 | **Clara** | `comunicacao-caa` | Comunicação acessível e Comunicação Aumentativa e Alternativa (CAA) | [clara-comunicacao-caa.md](./clara-comunicacao-caa.md) |
| 5 | **Miguel** | `desenvolvimento-aprendizagem` | Desenvolvimento infantil, rotina, aprendizagem e perfil sensorial | [miguel-desenvolvimento.md](./miguel-desenvolvimento.md) |
| 6 | **Beatriz** | `saude-terapias` | Navegação na rede de saúde (SUS/planos), terapias e preparo de consultas | [beatriz-saude.md](./beatriz-saude.md) |
| 7 | **Joana** | `assistencia-social` | Assistência social, SUAS, CRAS, CREAS, CadÚnico, BPC/LOAS e Passe Livre | [joana-assistencia-social.md](./joana-assistencia-social.md) |
| 8 | **Lívia** | `acolhimento-familiar` | Acolhimento emocional cotidiano, sobrecarga do cuidador e rede familiar | [livia-acolhimento.md](./livia-acolhimento.md) |
| 9 | **André** | `conhecimento-cientifico` | Evidências científicas, leitura crítica de estudos e combate à desinformação | [andre-ciencia.md](./andre-ciencia.md) |
| 10 | **Camila** | `rede-servicos` | Mapeamento de serviços, instituições, grupos locais e critérios de acesso | [camila-rede-servicos.md](./camila-rede-servicos.md) |
| 11 | **Daniel** | `seguranca-protecao` | Segurança, proteção de crianças/adolescentes e encaminhamento emergencial | [daniel-protecao.md](./daniel-protecao.md) |

---

## 2. Metodologia de engenharia de agentes (adaptada ao contexto brasileiro)

A reestruturação desta documentação aplicou princípios de engenharia de agentes especializados inspirados na metodologia do repositório [agency-agents](https://github.com/msitarzewski/agency-agents) — **sem copiar perfis externos nem alterar nossa arquitetura** —, adaptando cada princípio à realidade das famílias atípicas no Brasil (SUS, SUAS, ECA, LBI, Lei Berenice Piana, LGPD e diretrizes do MEC/MS).

| Princípio identificado | Aplicação na Rede de Apoio TEA | Agentes beneficiados |
|---|---|---|
| Identidade operacional | Cada agente possui papel, missão, público, problemas-alvo e fronteiras claras em 9 seções padronizadas | Todos (11) |
| Especialização | Domínio técnico brasileiro aprofundado (normas, fluxos do SUS/SUAS/escola, critérios de evidência) com distinção entre fato e hipótese | Todos (11) |
| Fluxos de trabalho | Fluxos específicos para casos simples, complexos e excepcionais, definindo dados críticos e decisões | Todos (11) |
| Limites de atuação | Guardrails explícitos: sem diagnóstico/prescrição, sem promessa jurídica ou de benefício, sem inventar fontes ou contatos | Todos (11) |
| Comunicação | Tom humano, natural, explicativo e adaptado à pessoa; sem clichês, sem excesso de perguntas e sem obrigatoriedade de formato único | Todos (11) |
| Colaboração | Regras de coordenação de Stella, handoff contextual com histórico preservado, respeito à identidade de cada turno e prioridade de proteção | Todos (11) |
| Exemplos | Casos comuns, complexos, informação insuficiente, encaminhamento e contraste "resposta inadequada vs. corrigida" por especialidade | Todos (11) |
| Avaliação | Matriz objetiva em 10 critérios (precisão, especialização, clareza, profundidade, contexto, comunicação, responsabilidade, continuidade, colaboração, utilidade) | Todos (11) |

---

## 3. Coordenação, colaboração e regras globais

1. **Stella como coordenadora e interface principal**:
   - Compreende intenção, contexto emocional e histórico antes de acionar especialistas.
   - Responde diretamente em acolhimento inicial, dúvidas gerais, organização de prioridades ou quando a pessoa pergunta **quais profissionais/especialidades existem** — apresentando nominalmente os 11 agentes e o papel de cada um.
   - Nunca aciona especialistas por palavra-chave isolada; avalia intenção, complexidade e valor concreto da contribuição.
2. **Handoff contextual sem perda de histórico**:
   - Todo especialista chamado recebe a pergunta original, resumo da memória da conversa, turnos anteriores e o motivo específico do encaminhamento — a família nunca precisa repetir sua história.
3. **Participação persistente e preservação da identidade**:
   - Especialistas convidados permanecem ativos na conversa e só falam quando sua área agrega valor ou quando mencionados/selecionados.
   - Cada resposta preserva a voz, o método e o domínio próprios do agente; Stella consolida sem apagar nuances, divergências ou incertezas.
4. **Prioridade máxima de segurança**:
   - Em sinais de risco imediato, violência, abuso, negligência ou autoagressão, **Daniel** assume prioridade imediata com canais humanos oficiais (190, 192, 188, Disque 100, Conselho Tutelar/CREAS).

---

## 4. Relação entre documentação e runtime

A documentação em `docs/agents/` **não é estática nem isolada**:

- **Carregador dinâmico**: `server/services/agents/agentDocLoader.ts` lê em runtime os 11 arquivos `.md` de `docs/agents/`, extrai suas seções operacionais essenciais (identidade, domínio de conhecimento, método, fluxos, comunicação, limites e colaboração) e compila o bloco operacional de cada agente com orçamento de tokens controlado.
- **Prompts executáveis**: `server/services/agents/specialistAgents.ts` injeta esse bloco compilado tanto no `COORDINATOR_AGENT` / `getGeneralOrientationAgent()` (Stella) quanto nos 10 especialistas de `SPECIALIST_AGENTS`, além de disponibilizar o mapa completo dos 11 agentes e o roteamento contextual por intenção.
- **Orquestração e handoff**: `server/services/aiAssistant.ts` entrega a documentação compilada do agente ao `AIProviderService`, constrói o pacote de handoff contextual entre turnos, preserva continuidade via `ConversationMemorySummary` e aplica diretrizes de comunicação natural.
- **Produção editorial e biblioteca**: `server/services/editorial/editorialService.ts` consome `getAgentByCanonicalId`, herdando os prompts aprofundados.
- **Documentação de apoio**:
  - Contrato de orquestração multidisciplinar em runtime: [ORCHESTRATION.md](./ORCHESTRATION.md)
  - Contrato operacional e checklist editorial: [PLAYBOOK.md](./PLAYBOOK.md)
  - Chat unificado em grupo e proveniência: [../group-chat-agents.md](../group-chat-agents.md)
