# Laço — Guia de implementação e operação

## Estado desta entrega
A primeira versão da interface Laço foi publicada em produção no domínio `https://kiany-julieta.vercel.app` a partir da branch `feature/laco-multitenant-platform` (commit `5fde5b6`). A migração multi-casal foi aplicada no Supabase em `20261202152051`. O PR #5 continua em Draft até concluir os testes ponta a ponta com dois casais reais de teste.

## O que já existe no código
- Painel do casal com contexto de evento e consulta de convidados filtrada por `event_id`.
- Definições persistentes de nomes, data, hora, local, mensagem e cores do convite.
- Portaria associada ao evento do utilizador, com check-in através da RPC específica do evento.
- Painel global `laco-admin.html` para registar eventos, definir plano, preço, validade, referência de pagamento e estado.
- Edge Function `laco-client-provision` publicada no Supabase (ACTIVE, versão 1, JWT verification activa).
- Migração SQL proposta para eventos, membros, subscrições, RLS, controlo de validade e check-in isolado.

## Sequência e validação
1. Backup da base de dados e Storage confirmado pelo proprietário antes da migração.
2. Frontend Laço publicado no domínio oficial com compatibilidade temporária com o esquema legado.
3. Migração `laco_multitenant_foundation_20261202` aplicada; a função antiga `process_checkin` foi removida.
4. Edge Function `laco-client-provision` publicada e confirmada ACTIVE, versão 1, `verify_jwt=true`.
5. Verificação pós-migração: 1 evento Kiany & Julieta, 1 membro owner, 1 subscrição Founder, 41 convidados, 0 check-ins e 0 registos sem `event_id`.
6. Teste RLS em contexto `authenticated`: o proprietário vê 1 evento e 41 convidados; um utilizador sem associação vê 0 eventos, 0 convidados e recebe `false` em `can_access_event`.
7. RPC de check-in validada sem escrita: o proprietário autenticado enviou um token de teste inexistente e recebeu `reason=not_found`, confirmando a passagem pela autorização do evento sem criar registos.
8. Teste de ponta a ponta com duas contas e dois casamentos, incluindo criação de casal pela Edge Function e check-in válido, continua pendente.
9. Validar owner/gate, estados de subscrição e experiência móvel antes de remover o Draft do PR #5.

## Criar um cliente
O painel Laço chama a Edge Function `laco-client-provision`:
- email do casal;
- palavra-passe inicial com pelo menos 12 caracteres;
- nomes dos noivos;
- slug único do convite;
- plano, preço, moeda e validade.

A função cria a conta Auth com `app_metadata.role=client`, cria o evento, associa o utilizador como `owner` e cria a subscrição como `pending`. Se a criação do evento falhar, elimina a conta recém-criada para não deixar um utilizador órfão.

Entregar a palavra-passe inicial ao casal por canal privado. O casal pode alterá-la na secção Segurança da Conta do seu painel. O painel não deve registar palavras-passe em notas, mensagens ou logs.

## Estados comerciais
- `pending`: pagamento ainda não confirmado; configurações acessíveis, operações de convidados/portaria bloqueadas.
- `trial`: acesso experimental activo.
- `active`: acesso pago activo.
- `past_due`: pagamento em atraso; operações bloqueadas.
- `suspended`: acesso suspenso pela administração.
- `cancelled`: acesso cancelado.
- `expired`: acesso expirado.

O acesso operacional é também verificado no servidor, não apenas escondido na interface.

## Planos
- `starter` — Essencial.
- `premium` — Premium.
- `assistido` — Assistido.
- `founder` — plano interno do evento original Kiany & Julieta.

A cobrança é manual nesta fase. Não existe integração de gateway nem custo de transacção adicionado.

## Preservação do evento Kiany & Julieta
A migração cria o evento `kiany-julieta`, associa a conta admin actual como owner e atribui a esse evento os convidados e check-ins existentes que ainda não tenham `event_id`. Não elimina convidados nem registos.

## Limitações conhecidas / próxima evolução
- O painel ainda selecciona automaticamente o primeiro evento associado à conta; falta selector quando uma conta tiver vários eventos.
- O convite é actualmente gerado em PDF/PNG no painel; falta a página pública de convite por slug.
- O provisionamento por Edge Function está publicado no Supabase; ainda falta validar a criação real de um casal após a migração.
- A migração multi-casal já foi aplicada; faltam os testes ponta a ponta com duas contas de casal distintas.
- Falta validar a experiência completa em telemóvel e executar testes reais de isolamento com dois casais.

## Regra de segurança
Não remover autenticação. Não expor chaves administrativas no browser. Não activar contas sem confirmação comercial. Não aplicar migrações em produção sem backup, revisão e aprovação. A portaria valida o acesso através de `can_access_event`, que devolve apenas verdadeiro/falso e não expõe valores comerciais da subscrição. As três funções SECURITY DEFINER expostas no schema public (`platform_create_event`, `platform_update_subscription`, `process_event_checkin`) têm EXECUTE apenas para authenticated e validam o papel global ou a associação ao evento antes de operar; o alerta do advisor é revisto como aviso de desenho, não como acesso anónimo. A protecção contra palavras-passe comprometidas permanece desactivada: a Supabase documenta essa opção como disponível apenas no plano Pro ou superior; não fazer upgrade nem gerar custos sem autorização.


## Tipos de evento
A plataforma suporta três tipos de evento no mesmo modelo multi-tenant:
- `wedding` — Casamento, com os dois nomes do casal.
- `engagement` — Noivado, com os dois nomes do casal.
- `birthday` — Aniversário, com o nome do aniversariante e idade opcional (1–120).

A tabela `events` contém `event_type` (default `wedding`) e `celebrant_age` (opcional). A migração preserva eventos existentes e classifica-os como casamento por omissão. O painel de administração permite escolher o tipo ao criar o evento; o painel do evento e a portaria apresentam títulos adequados. Convidados, subscrições, RLS e check-in continuam partilhados e isolados por `event_id`. A função `platform_create_event` mantém compatibilidade com o provisionamento anterior através de valores predefinidos, e o painel aplica os detalhes específicos do tipo após a criação da conta.


## Implementação dos tipos de evento (02-12-2026)
O esquema de produção inclui `events.event_type` (`wedding`, `engagement`, `birthday`) e `events.celebrant_age`. Os eventos existentes mantêm `wedding` por omissão. O painel administrativo cria a conta através da Edge Function existente e, em seguida, chama a RPC protegida `platform_set_event_type` para aplicar o tipo escolhido; esta RPC valida o papel global e os campos antes de actualizar o evento. A idade comemorada é opcional e pode ser actualizada pelo proprietário do evento. A RPC `platform_create_event` foi actualizada com parâmetros opcionais e o overload legado foi removido para evitar ambiguidades, mantendo compatibilidade com a Edge Function actualmente publicada.
