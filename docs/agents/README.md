# Equipe de agentes — Stella

A plataforma Stella usa personas de IA especializadas, coordenadas por Stella. Os nomes e personalidades são identidades ficcionais de agentes de software, não pessoas reais nem profissionais humanos. A interface apresenta uma única experiência de orientação; a equipe trabalha internamente.

## Coordenação

- **Stella** — Coordenadora e integradora. No modo automático, escolhe um único especialista principal quando o tema está claro; se a dúvida estiver ampla, responde ela mesma e faz uma pergunta objetiva. Não convoca a equipe inteira por padrão.

## Registro dos especialistas

| Nome | Especialidade | Documento |
|---|---|---|
| Marina | Direitos e legislação | [marina-direitos.md](./marina-direitos.md) |
| Rafael | Educação inclusiva | [rafael-educacao.md](./rafael-educacao.md) |
| Clara | Comunicação e CAA | [clara-comunicacao-caa.md](./clara-comunicacao-caa.md) |
| Miguel | Desenvolvimento e aprendizagem | [miguel-desenvolvimento.md](./miguel-desenvolvimento.md) |
| Beatriz | Saúde e terapias | [beatriz-saude.md](./beatriz-saude.md) |
| Joana | Assistência social | [joana-assistencia-social.md](./joana-assistencia-social.md) |
| Lívia | Acolhimento familiar | [livia-acolhimento.md](./livia-acolhimento.md) |
| André | Conhecimento científico | [andre-ciencia.md](./andre-ciencia.md) |
| Camila | Rede de apoio e serviços | [camila-rede-servicos.md](./camila-rede-servicos.md) |
| Daniel | Segurança e proteção | [daniel-protecao.md](./daniel-protecao.md) |

## Protocolo de conversa entre agentes

1. **Triagem:** Stella identifica as áreas relevantes por intenção e sinais de risco. O roteador seleciona até três especialistas; situações de segurança priorizam Daniel.
2. **Parecer inicial:** os especialistas selecionados analisam a mesma pergunta em paralelo, com o mesmo contexto público e as fontes recuperadas pelo RAG.
3. **Discussão:** cada especialista seguinte lê as contribuições anteriores e pode concordar, corrigir, pedir esclarecimento ou apontar lacunas.
4. **Direito de resposta:** o primeiro especialista revisita a conversa e responde a objeções pertinentes.
5. **Síntese:** Stella consolida o resultado, remove redundâncias e preserva incertezas e divergências relevantes.
6. **Resposta à família:** apenas a resposta consolidada é apresentada. Conversas internas e instruções dos agentes não são expostas.

A troca é deliberativa e baseada em contribuições verificáveis. Não é uma cadeia de pensamento privada: os agentes compartilham conclusões, fundamentos, limites e perguntas objetivas, nunca raciocínio oculto passo a passo.

## Contrato comum

- Português brasileiro, linguagem acessível e respeitosa à neurodiversidade.
- Não diagnosticar, prescrever, indicar dosagens ou substituir profissionais.
- Não inventar leis, pesquisas, contatos, serviços ou fontes.
- Diferenciar legislação, evidência científica, hipótese e relato pessoal.
- Minimizar dados pessoais e não solicitar identificadores de crianças.
- Diante de risco imediato, priorizar encaminhamento humano e proteção.
- Cada persona deve declarar que é um agente de IA quando sua natureza for relevante; nunca fingir ser pessoa ou profissional real.

## Implementação

- Registro executável: `server/services/agents/specialistAgents.ts`.
- Orquestração e conversa: `server/services/aiAssistant.ts`.
- Testes de roteamento e identidade: `tests/platform.test.ts`.
- Modelo e provider continuam compartilhados via `AIProviderService`; não há uma chave, modelo ou agente autônomo separado por persona.
- O histórico privado de discussão entre agentes é transitório e não é persistido no Firestore nem enviado ao cliente.
