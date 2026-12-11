# Chat de grupo com participação de agentes de IA

## Experiência
- Conversas privadas continuam sendo entre pessoas.
- Conversas de grupos de apoio podem incluir respostas de agentes sob demanda.
- O membro escolhe um agente no seletor do compositor e envia uma mensagem; primeiro a mensagem humana aparece no grupo e, depois, a resposta do agente entra no mesmo histórico.
- Helena é a opção geral. Também é possível chamar Marina, Rafael, Clara, Miguel, Beatriz, Joana, Lívia, André, Camila e Daniel.
- Daniel tem prioridade automática quando a mensagem apresenta sinais de violência, abuso ou risco, mesmo que outro agente tenha sido selecionado.
- Mensagens comuns continuam apenas entre pessoas. Não há respostas automáticas em cada mensagem.
- O endpoint recebe apenas o texto enviado explicitamente para o agente. O histórico do grupo, mensagens anteriores, anexos e dados de outros participantes não são enviados à IA.
- A resposta e até quatro referências recuperadas pelo RAG são publicadas no mesmo histórico, com identidade visual distinta e indicação de quem solicitou a resposta.

## Componentes
- Interface: `src/components/RealtimeChat.tsx`.
- Tipos de mensagem: `src/types/domain.ts`.
- Persistência do histórico compartilhado: `src/services/firestoreService.ts`.
- Endpoint autenticado: `POST /api/ai/group-chat` em `server/app.ts`.
- Seleção e personalidade: `server/services/agents/specialistAgents.ts`.
- Orquestração e síntese: `server/services/aiAssistant.ts`.
- Autorização Firestore: `firestore.rules`.

## Privacidade e autorização
- O endpoint exige Firebase Authentication e usa o rate limiter de IA existente.
- A resposta de agente só pode ser registrada em conversa do tipo grupo, por um membro autenticado já inscrito na sala, com ID de agente permitido.
- A chamada não encaminha histórico ou anexos. A interface informa explicitamente que somente a mensagem atual será processada.
- Conversas diretas não aceitam mensagens marcadas como resposta de agente.

## Limite de proveniência nesta etapa
As regras atuais do Firestore exigem que mensagens sejam gravadas por um membro autenticado. Por isso, a resposta gerada é persistida pelo cliente solicitante com `agentId` e a interface a identifica como resposta de IA solicitada por esse membro. O campo não é uma identidade Firebase independente nem uma assinatura criptográfica do servidor; um cliente modificado poderia falsificar esse metadado. Isso não concede privilégios adicionais, mas não deve ser confundido com autenticação criptográfica do agente.

Para uma identidade de agente impossível de falsificar, a próxima evolução de infraestrutura é persistir respostas por uma Cloud Function/serviço confiável com credencial IAM do Firebase Admin e regras que neguem criação de mensagens de agente pelo cliente. Não se deve expor uma chave de serviço no frontend.

## Segurança e limites
- Agentes não são membros humanos, não recebem permissões de grupo, não aprovam membros e não moderam por conta própria.
- A IA não pode ler mensagens anteriores automaticamente; o usuário precisa incluir na mensagem o contexto que deseja compartilhar.
- Mensagens e respostas permanecem sujeitas às regras de acesso e moderação do chat.
- Respostas não substituem profissionais e não devem solicitar dados identificáveis de crianças.
