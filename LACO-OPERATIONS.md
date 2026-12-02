# Laço — Guia de implementação e operação

## Estado desta entrega
Esta é uma implementação em desenvolvimento na branch `feature/laco-multitenant-platform`. Não é ainda a versão comercial publicada.

## O que já existe no código
- Painel do casal com contexto de evento e consulta de convidados filtrada por `event_id`.
- Definições persistentes de nomes, data, hora, local, mensagem e cores do convite.
- Portaria associada ao evento do utilizador, com check-in através da RPC específica do evento.
- Painel global `laco-admin.html` para registar eventos, definir plano, preço, validade, referência de pagamento e estado.
- Edge Function `laco-client-provision` publicada no Supabase (ACTIVE, versão 1, JWT verification activa).
- Migração SQL proposta para eventos, membros, subscrições, RLS, controlo de validade e check-in isolado.

## Sequência obrigatória antes de produção
1. Rever a migração `supabase/migrations/20261202_laco_multitenant_foundation.sql`.
2. Confirmar backup recente da base de dados e exportação de convidados/check-ins.
3. Publicar primeiro o frontend compatível com o esquema legado, para que a portaria deixe de depender da RPC antiga.
4. Aplicar a migração apenas depois da validação do deploy e confirmar que o proprietário actual tem `app_metadata.role=admin`.
5. A Edge Function `laco-client-provision` já está publicada com `verify_jwt=true`; confirmar o domínio permitido em `LACO_ALLOWED_ORIGIN`.
6. Testar com duas contas e dois eventos de teste; verificar que um casal não lê, altera ou valida convidados do outro.
7. Testar owner, gate, administração da plataforma e subscrições pendente, activa, suspensa e expirada.
8. Só depois, aprovar o PR e concluir a publicação comercial.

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
- A migração multi-casal ainda não foi aplicada à base de dados.
- Falta validar a experiência completa em telemóvel e executar testes reais de isolamento com dois casais.

## Regra de segurança
Não remover autenticação. Não expor chaves administrativas no browser. Não activar contas sem confirmação comercial. Não aplicar migrações em produção sem backup, revisão e aprovação. A portaria valida o acesso através de `can_access_event`, que devolve apenas verdadeiro/falso e não expõe valores comerciais da subscrição.
