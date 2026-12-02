# Laço — Guia de implementação e operação

## Estado desta entrega
Esta é uma implementação em desenvolvimento na branch `feature/laco-multitenant-platform`. Não é ainda a versão comercial publicada.

## O que já existe no código
- Painel do casal com contexto de evento e consulta de convidados filtrada por `event_id`.
- Definições persistentes de nomes, data, hora, local, mensagem e cores do convite.
- Portaria associada ao evento do utilizador, com check-in através da RPC específica do evento.
- Painel global `laco-admin.html` para registar eventos, definir plano, preço, validade, referência de pagamento e estado.
- Edge Function `laco-client-provision` para criação de contas de cliente e evento com papel `client`.
- Migração SQL proposta para eventos, membros, subscrições, RLS, controlo de validade e check-in isolado.

## Sequência obrigatória antes de produção
1. Rever a migração `supabase/migrations/20261202_laco_multitenant_foundation.sql`.
2. Confirmar backup recente da base de dados e exportação de convidados/check-ins.
3. Aplicar a migração apenas numa janela autorizada e depois de validar que o utilizador proprietário actual tem `app_metadata.role=admin`.
4. Publicar a Edge Function `laco-client-provision` com `verify_jwt=true`. A função usa as variáveis de ambiente standard do Supabase e não contém chaves no repositório.
5. Configurar `LACO_ALLOWED_ORIGIN` para o domínio oficial da plataforma.
6. Testar com duas contas e dois eventos de teste; verificar que um casal não lê, altera ou valida convidados do outro.
7. Testar conta owner, conta gate, conta da plataforma, subscrição pendente, activa, suspensa e expirada.
8. Só depois, aprovar o PR, fazer merge e publicar.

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
- O provisionamento por Edge Function está escrito no repositório, mas ainda não foi publicado no Supabase.
- A migração multi-casal ainda não foi aplicada à base de dados.
- Falta validar a experiência completa em telemóvel e executar testes reais de isolamento com dois casais.

## Regra de segurança
Não remover autenticação. Não expor chaves administrativas no browser. Não activar contas sem confirmação comercial. Não aplicar migrações em produção sem backup, revisão e aprovação.
