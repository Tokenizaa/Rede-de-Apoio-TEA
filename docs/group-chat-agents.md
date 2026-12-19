# Contrato de participação de agentes em conversas humanas e colaborativas

## Regra principal: presença não é convocação

- Uma conversa entre humanos é, por padrão, uma conversa humana. Agentes permanecem silenciosos.
- A existência de um agente na lista de participantes, no roster ou no histórico não autoriza respostas automáticas.
- Mensagens dirigidas a outro participante humano, inclusive menções como `@netto`, nunca convocam agentes.
- Adicionar um agente à sala apenas o deixa disponível; não altera o modo de resposta.
- O modo padrão de grupos mistos é silencioso para agentes.

## Formas válidas de convocação

1. **Menção direta `@Agente`:** convoca somente o agente mencionado. Se houver mais de uma menção, convoca somente os agentes explicitamente mencionados.
2. **Seleção explícita no seletor:** convoca somente o agente selecionado.
3. **Convocação de equipe:** quando a pessoa pede equipe, análise conjunta ou solicita que Stella convoque especialistas, Stella coordena os agentes necessários e registra cada convocação.
4. **Modo automático/equipe:** só funciona quando a pessoa seleciona esse modo deliberadamente. Nunca é ativado apenas porque há agentes na sala.

## Limites de comportamento

- Agentes não respondem a conversas humanas paralelas.
- Um agente não fala em nome de outro e não pode afirmar que consultou alguém sem chamada real e contribuição registrada.
- Stella não transforma uma menção direta a ela em reunião multidisciplinar sem pedido explícito de equipe.
- Uma resposta encerra a participação daquele agente naquele turno. Mensagens humanas posteriores não reabrem a execução.
- A triagem de segurança mantém precedência quando o usuário efetivamente convoca a IA e a triagem identifica risco.
- Cada contribuição aparece com identidade do agente que realmente a gerou.

## Roteamento e contexto

Cada invocação preserva ID da conversa e mensagem de origem, autor que convocou, IDs estáveis dos agentes convocados, histórico permitido, motivo/estado da convocação e autoria da contribuição. Menções a pessoas e agentes são resolvidas separadamente. Não inferir convocação pela mera presença de um nome próprio.

## Anexos e multimodalidade

- Imagens, PDFs e outros anexos não convocam agentes automaticamente.
- A análise visual só é executada quando solicitada ou autorizada por configuração explícita da sala.
- O resultado visual deve manter referência ao anexo original e só ser encaminhado aos agentes autorizados.

## Qualidade editorial

As respostas devem ser acolhedoras, explicativas e legíveis, contextualizar o caso, traduzir termos técnicos, explicar o motivo das orientações e apresentar próximos passos executáveis. Evitar respostas telegráficas, repetitivas, truncadas ou listas genéricas.

## Componentes e serviços

- Interface e invocação: `src/components/ChatWorkspace.tsx`.
- Persistência: `src/services/firestoreService.ts`.
- Endpoint autenticado: `POST /api/ai/group-chat` em `server/app.ts`.
- Seleção e equipe: `server/services/agents/specialistAgents.ts`.
- Orquestração, handoff e síntese: `server/services/aiAssistant.ts`.
- Autorização: `firestore.rules`.

## Privacidade e proveniência

O endpoint exige Firebase Authentication e rate limiting. A resposta é persistida pelo cliente solicitante com `agentId`; esse metadado não é identidade Firebase independente nem assinatura criptográfica do servidor. Para proveniência inviolável, respostas devem futuramente ser persistidas por serviço confiável com Firebase Admin, negando criação de mensagens de agente pelo cliente. Nunca expor chave de serviço no frontend.

Agentes não são membros humanos, não recebem permissões de grupo, não aprovam membros e não moderam por conta própria. A IA não substitui profissionais e não deve solicitar dados identificáveis de crianças.
