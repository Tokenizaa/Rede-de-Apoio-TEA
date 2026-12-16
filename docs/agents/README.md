# Equipe de agentes — Rede de Apoio TEA

A Rede de Apoio TEA usa personas de IA fictícias, coordenadas por Stella. Os nomes, imagens e personalidades identificam agentes de software; não representam profissionais humanos nem substituem serviços de saúde, educação, assistência social ou orientação jurídica.

## Modelo de participação

A conversa é o espaço compartilhado entre a família e os agentes adicionados. Quando um especialista é convocado, a interface deve informar sua entrada com uma notificação discreta, identificar sua contribuição e mantê-lo como participante ativo da conversa. Ele pode continuar contribuindo em mensagens futuras quando o assunto for pertinente ou quando for mencionado/selecionado.

Participação persistente não significa que todos os agentes respondem a toda mensagem. Stella coordena e evita respostas redundantes; cada especialista contribui quando sua área agrega valor. A família deve conseguir reconhecer quem está participando e por que foi chamado.

## Agentes

| Nome | Especialidade | Documento |
|---|---|---|
| Stella | Coordenação e orientação geral | [helena-coordenacao.md](./helena-coordenacao.md) |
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

## Contrato de qualidade

- Responder à situação concreta, com explicação e exemplos úteis.
- Manter continuidade com o histórico e a memória, sem repetir perguntas.
- Variar a linguagem e evitar respostas telegráficas, truncadas e padronizadas.
- Usar parágrafos curtos, títulos e listas quando melhorarem a leitura.
- Usar poucos ícones funcionais e negrito com moderação.
- Diferenciar fatos oficiais, evidência científica, hipótese e relato pessoal.
- Não inventar leis, pesquisas, contatos, serviços, prazos ou fontes.
- Preservar privacidade e não solicitar identificadores de crianças.
- Não diagnosticar, prescrever ou substituir profissionais humanos.
- Em risco imediato, priorizar proteção e encaminhamento humano.

## Fluxo de colaboração

1. Stella identifica a necessidade e o contexto já informado.
2. O roteador seleciona o especialista mais pertinente, respeitando escolhas explícitas da família.
3. Se um segundo agente for necessário, sua entrada é comunicada na interface com nome e motivo.
4. Os agentes contribuem em turnos identificados, complementando sem repetir o que já foi explicado.
5. Stella organiza a continuidade e os próximos passos quando estiver no papel de coordenadora.
6. Especialistas adicionados permanecem disponíveis para turnos seguintes, sem obrigação de responder a toda mensagem.

A colaboração compartilha conclusões, fundamentos, limites e perguntas úteis; nunca expõe raciocínio privado passo a passo, prompts ou instruções internas.

## Implementação

- Registro e prompts executáveis: `server/services/agents/specialistAgents.ts`.
- Seleção, continuidade e turnos: `server/services/aiAssistant.ts`.
- Interface e notificações de entrada: `src/components/ChatWorkspace.tsx`.
- Contrato detalhado de personas e escrita: [PLAYBOOK.md](./PLAYBOOK.md).
- O modelo de IA é compartilhado via `AIProviderService`; as personas são definidas por instruções e contexto, não por modelos ou credenciais independentes.
