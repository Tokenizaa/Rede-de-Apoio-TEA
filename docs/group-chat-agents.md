# Participação de agentes em conversas

## Objetivo de produto

A família deve conversar em um único espaço, com pessoas e agentes quando o produto e as permissões permitirem. Os agentes devem contribuir com identidades e competências distintas, mantendo uma experiência simples e um histórico compreensível.

## Estado técnico documentado nesta revisão

A implementação anterior descreve o endpoint POST /api/ai/group-chat, a seleção de um agente e a persistência da resposta pelo cliente solicitante com metadados de agentId. As regras atuais não dão a agentes uma identidade Firebase independente. O documento anterior também registra que o endpoint não encaminha automaticamente o histórico completo do grupo ou anexos.

Portanto, não confundir a presença de uma resposta identificada como agente com:
- agente autenticado como membro independente;
- conversa multiagente persistente;
- delegação de tarefas;
- execução assíncrona;
- leitura automática de todo o histórico;
- prova criptográfica da autoria do agente.

Essas capacidades exigem implementação própria e testes de autorização. Não devem ser presumidas pela interface.

## Contrato funcional esperado

- A família pode solicitar uma contribuição de um agente sem sair da conversa.
- Helena pode sugerir um especialista quando a necessidade ultrapassar sua área.
- O usuário mantém controle sobre compartilhamento de contexto sensível, respeitando as regras de segurança.
- O especialista recebe somente o contexto necessário e permitido.
- A resposta deve identificar claramente o agente que contribuiu.
- Helena integra a contribuição e continua responsável pela síntese quando estiver coordenando.
- Agentes podem solicitar complementos uns aos outros por meio do orquestrador, sem simular conversas que não ocorreram.

## Convocação versus delegação

Convocação é uma consulta pontual. Delegação exige tarefa persistida com solicitante, responsável, conversa, objetivo, instruções, contexto autorizado, resultado esperado, estado e entrega. Uma mensagem de intenção não comprova execução. A plataforma só pode mostrar “em andamento” ou “concluída” quando houver eventos reais que sustentem o estado.

Estados recomendados: pending, accepted, in_progress, completed, blocked, failed e cancelled. Operações devem ser idempotentes e limitar ciclos, duplicações, custo e duração.

## Contrato de segurança

- Exigir Firebase Authentication nas rotas privadas.
- Verificar associação e autorização do usuário na conversa.
- Não ampliar acesso de agentes às mensagens ou anexos por conveniência.
- Não aceitar identidade de agente declarada pelo cliente como prova de autoria.
- Não expor credenciais administrativas no frontend.
- Não enfraquecer regras Firestore para fazer a colaboração funcionar.
- Minimizar dados pessoais, especialmente dados de crianças.
- Registrar eventos de execução sem armazenar conteúdo sensível desnecessário.

## Componentes de referência

- Interface: src/components/RealtimeChat.tsx e componentes atuais do workspace.
- Tipos: src/types/domain.ts.
- Persistência: src/services/firestoreService.ts.
- Endpoint: POST /api/ai/group-chat em server/app.ts.
- Identidades: server/services/agents/specialistAgents.ts.
- Orquestração: server/services/aiAssistant.ts.
- Autorização: firestore.rules.

## Testes necessários antes de declarar pronto

1. Usuário autenticado e membro autorizado solicita agente.
2. Usuário não membro é bloqueado.
3. Agente recebe apenas contexto permitido.
4. Resposta aparece no histórico correto e com autoria/proveniência honesta.
5. Convocação de segundo agente funciona sem criar outra conversa.
6. Delegação cria tarefa persistente e entrega resultado verificável.
7. Reabertura da conversa mantém histórico e estados.
8. Requisições duplicadas não duplicam tarefas ou respostas.
9. Falha do provedor resulta em estado de falha explícito, sem mensagem inventada.
10. Regras impedem leitura e escrita entre usuários não autorizados.

## Limite de afirmação

Este documento especifica o contrato esperado e registra limites conhecidos da arquitetura descrita anteriormente. Não declara que todas as capacidades estão implementadas. A confirmação exige leitura do código atual, testes reais com autenticação e validação das regras Firestore.
