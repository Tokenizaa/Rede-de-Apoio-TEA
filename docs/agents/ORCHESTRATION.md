# Contrato de orquestração multidisciplinar da Stella

Este documento descreve o comportamento implementado no runtime. É uma referência operacional, não um agente autônomo separado nem uma promessa de execução em segundo plano.

## Objetivo

A pessoa conversa naturalmente com Stella. Não precisa conhecer nomes de especialistas, usar `@` ou pedir uma equipe multidisciplinar. Stella identifica a intenção, seleciona competências pertinentes, encaminha contexto, recebe contribuições e entrega uma resposta final integrada.

## Fluxo em tempo de mensagem

1. **Análise da intenção e segurança** — `collaborateInConversation()` sanitiza a mensagem, aplica triagem de segurança, consulta a biblioteca e considera histórico/memória.
2. **Roteamento por competência** — `routeSpecialistAgentsWithContext()` classifica palavras-chave da mensagem e contexto recente, com até três candidatos. Situações de segurança mantêm prioridade absoluta; perguntas sobre a composição da equipe permanecem com Stella.
3. **Decisão de complexidade** — perguntas com pelo menos duas competências identificadas e sinais de complexidade (mensagem extensa, múltiplas perguntas ou pedido integrado) acionam Stella e até três especialistas. Dúvidas simples continuam com um único agente.
4. **Handoff contextual** — cada agente recebe a pergunta original, objetivo, fatos do histórico, memória, orientações anteriores e contribuições já produzidas. A instrução limita cada agente à sua especialidade e pede complementação sem repetição.
5. **Síntese final** — quando mais de um agente participou, uma chamada final de Stella integra as contribuições em uma resposta única. As contribuições e os IDs dos agentes permanecem no retorno estruturado para rastreabilidade.

## Limites e preferências

- Máximo de quatro turnos de agentes por mensagem, incluindo Stella (coordenação + até três especialistas).
- Um opt-out explícito (“só com você”, “não chame outros agentes”) desativa novas convocações automáticas e é preservado na memória da conversa.
- Menções explícitas a agentes e convites aceitos continuam funcionando.
- A rota de segurança tem precedência sobre a seleção comum.
- Uma pergunta simples não deve gerar uma reunião artificial de agentes.
- Falha na síntese não apaga contribuições já obtidas; o sistema usa as contribuições como fallback, sem afirmar que a síntese foi concluída.
- O modelo principal continua sendo o provedor NVIDIA/Nemotron configurado no `AIProviderService`, com o fallback existente.

## Relação com Paperclip

A referência é conceitual: separação de responsabilidades, atribuição explícita, handoff contextual, estados de execução e rastreabilidade. Paperclip não é dependência e não deve ser instalado. A execução continua dentro do serviço atual da aplicação.

## O que não está implementado por este contrato

- Heartbeats agendados ou execução autônoma em segundo plano.
- Fila persistente de tarefas distribuídas entre agentes.
- Controle de orçamento por agente ou aprovação humana de tarefas.
- Um agente não executa ferramentas externas só por estar listado na documentação.

Essas capacidades exigiriam serviços e persistência próprios; não devem ser simuladas por texto de prompt.

## Verificação

Os testes em `tests/agent-orchestration.test.ts` cobrem seleção automática de especialista em dúvida simples, coordenação multidisciplinar em pergunta complexa, síntese final e respeito ao opt-out. A validação de integração/produção deve também confirmar a resposta HTTP, os IDs convocados, eventos de convocação e comportamento do frontend.
