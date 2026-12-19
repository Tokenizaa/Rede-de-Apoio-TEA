# Contrato de orquestração da Stella

Este documento descreve o comportamento esperado do runtime para conversas individuais e salas com múltiplos humanos. Não representa execução autônoma em segundo plano.

## Regra de participação

**Presença na sala não é convocação.** O roster informa quem está disponível, não quem deve responder.

- Conversas humanas, inclusive salas com agentes cadastrados, permanecem silenciosas até convocação explícita.
- Uma menção `@Agente` convoca somente aquele agente.
- A seleção explícita convoca somente o agente selecionado.
- Stella reúne especialistas apenas quando a pessoa pede equipe/análise conjunta ou solicita nominalmente que ela convoque colegas.
- O modo automático/equipe é uma escolha deliberada. Não é inferido da lista de participantes.
- Uma contribuição encerra a participação do agente naquele turno. Mensagens humanas seguintes não reativam a equipe.
- A triagem de segurança continua prioritária quando uma invocação de IA foi solicitada.

## Fluxo de execução

1. A interface identifica menção, seleção individual ou modo equipe.
2. Sem convocação, a mensagem é persistida como mensagem humana e nenhuma chamada ao serviço de IA é feita.
3. Com menção ou seleção individual, o backend executa somente o agente indicado, salvo encaminhamento de segurança obrigatório.
4. Com pedido explícito de equipe ou modo automático selecionado, Stella identifica competências pertinentes, convoca até dois especialistas além dela e registra cada handoff.
5. Cada agente recebe somente o contexto permitido e necessário.
6. Quando houver múltiplas contribuições reais, Stella produz síntese final.
7. O turno termina; não há participação contínua em mensagens posteriores sem nova convocação.

## Identidade e rastreabilidade

Cada execução mantém ID da conversa e mensagem de origem, autor que convocou, IDs canônicos convocados, motivo/estado, contribuição individual e agente responsável pela síntese. Um agente não afirma ter consultado outro sem execução e contribuição registrada.

## Limites

- Máximo de três turnos por mensagem, incluindo Stella.
- Opt-out impede convocações automáticas adicionais.
- Menções a agentes são resolvidas por ID estável; menções a humanos não acionam IA.
- Perguntas simples não geram reuniões artificiais.
- Falha na síntese não deve ser apresentada como síntese concluída.
- O modelo principal continua sendo o NVIDIA/Nemotron configurado no serviço, com fallback existente.

## Multimodalidade

Anexos não acionam análise automaticamente. Imagens e documentos só são processados mediante solicitação ou política explícita da sala. O serviço visual deve devolver evidências estruturadas e preservar referência ao arquivo original.

## Relação com Paperclip

A referência é conceitual: separação de responsabilidades, atribuição explícita, handoff contextual, estados de execução e rastreabilidade. Paperclip não é dependência.

## O que não está implementado

- Heartbeats agendados ou execução autônoma em segundo plano.
- Fila persistente de tarefas distribuídas.
- Controle de orçamento por agente ou aprovação humana de tarefas.
- Ferramentas externas executadas autonomamente por agentes.

## Verificação

Os testes cobrem seleção individual, isolamento de agentes apenas presentes no roster, coordenação multidisciplinar explícita, síntese e opt-out. A integração deve confirmar que mensagens humanas sem convocação não chamam o backend de IA.
