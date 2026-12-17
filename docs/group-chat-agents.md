# Chat de grupo com participação de agentes de IA

## Experiência esperada
- Conversas privadas continuam protegidas e só se tornam compartilhadas quando alguém convida participantes.
- Grupos de apoio podem incluir agentes sob demanda.
- O membro pode selecionar um agente ou mencioná-lo por `@nome`.
- Quando um agente novo é convocado, a interface apresenta uma notificação discreta, sem modal, com o nome e o motivo da entrada.
- O agente passa a integrar a lista de participantes ativos e pode continuar contribuindo em mensagens posteriores quando o assunto for pertinente ou quando for mencionado/selecionado.
- Agentes ativos não respondem automaticamente a toda mensagem. A coordenação deve evitar ruído e repetição.
- Cada contribuição aparece no histórico com identidade visual, nome e especialidade.
- Stella mantém a continuidade e coordena a equipe; Daniel tem prioridade em situações de risco e proteção.

## Continuidade e contexto
- A lista de agentes ativos deve acompanhar a conversa e ser enviada ao serviço de orquestração.
- A seleção de um agente já ativo deve preservar sua identidade e histórico.
- Menções explícitas precisam resolver o ID estável do agente, não apenas detectar que existe um nome no texto.
- Um agente convidado deve ler o histórico permitido e as contribuições anteriores antes de responder.
- Não repetir explicações ou perguntas já respondidas.
- Não enviar anexos ou dados privados que não sejam necessários para a pergunta e autorizados pelo usuário.

## Qualidade editorial
As respostas devem ser acolhedoras, explicativas e legíveis. Devem contextualizar o caso, traduzir termos técnicos, explicar o motivo das orientações e apresentar próximos passos executáveis. Evitar respostas telegráficas, repetitivas, truncadas, com frases isoladas em sequência ou listas genéricas. Usar títulos, parágrafos curtos, listas e poucos ícones apenas quando ajudarem a leitura.

## Componentes e serviços
- Interface: `src/components/ChatWorkspace.tsx`.
- Tipos de mensagem: `src/types/domain.ts`.
- Persistência do histórico compartilhado: `src/services/firestoreService.ts`.
- Endpoint autenticado: `POST /api/ai/group-chat` em `server/app.ts`.
- Compilação documental em runtime: `server/services/agents/agentDocLoader.ts`.
- Seleção, equipe e personalidade: `server/services/agents/specialistAgents.ts`.
- Orquestração, handoff contextual e síntese: `server/services/aiAssistant.ts`.
- Autorização Firestore: `firestore.rules`.

## Privacidade e autorização
- O endpoint exige Firebase Authentication e usa o rate limiter de IA existente.
- A resposta de agente só pode ser registrada em conversa de grupo por membro autenticado já inscrito na sala.
- A chamada deve enviar apenas o contexto necessário à orientação.
- Conversas e anexos não devem ser expostos a agentes sem autorização explícita.

## Proveniência
As regras atuais exigem que mensagens sejam gravadas por membro autenticado. A resposta gerada é persistida pelo cliente solicitante com `agentId` e identificada na interface como resposta de IA solicitada por esse membro. Esse campo não é identidade Firebase independente nem assinatura criptográfica do servidor; um cliente modificado poderia falsificar o metadado.

Para identidade de agente impossível de falsificar, a evolução necessária é persistir respostas por serviço confiável com Firebase Admin e negar criação de mensagens de agente pelo cliente. Nunca expor chave de serviço no frontend.

## Limites de segurança
Agentes não são membros humanos, não recebem permissões de grupo, não aprovam membros e não moderam por conta própria. A IA não substitui profissionais e não deve solicitar dados identificáveis de crianças.
