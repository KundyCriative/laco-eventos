# Laço — Gestão de Casamentos

## Objectivo
Transformar a aplicação originalmente criada para Kiany & Julieta numa plataforma multi-casal comercializável, mantendo o evento original como primeiro cliente e preservando convidados e check-ins.

## Marca
- Nome de trabalho: **Laço**
- Descrição: Gestão de Casamentos
- Slogan sugerido: Um dia único. Tudo organizado.
- Nome/domínio/marca ainda carecem de pesquisa de disponibilidade e validação jurídica antes de investimento comercial.

## Modelo de produto
### Administração da plataforma
A equipa proprietária da Laço gere:
- criação e activação de eventos/contas de casal;
- planos, preços, datas de início e validade;
- pagamentos registados manualmente na primeira versão;
- estado de cada acesso: pendente, teste, activo, em atraso, suspenso, cancelado ou expirado;
- suporte e notas administrativas.

A administração da plataforma deve ser um papel separado (app_metadata.role = platform_admin). Não reutilizar o papel admin dos noivos como administrador global.

### Área privada do casal
Cada evento terá:
- dois nomes dos noivos;
- data, hora, fuso horário e local;
- título e mensagem do convite;
- tema visual (cores, monograma, imagem/capa e modelo);
- convidados, lotação, mesas, QR Codes e contactos;
- portaria e histórico de entradas;
- estado e validade do acesso.

### Isolamento
Cada linha de convidados e de check-ins pertence a um event_id. O utilizador só pode consultar ou alterar dados de eventos em que tem associação explícita. O papel gate tem apenas leitura de convidados e autorização para usar a RPC de check-in do seu evento. A administração global é separada.

## Planos iniciais (proposta, ainda sem preços fixos)
- Essencial: um evento, gestão de convidados, convites PDF/PNG e scanner QR.
- Premium: Essencial + modelos visuais extra, exportações e relatórios avançados.
- Assistido: Premium + configuração e apoio operacional pela equipa Laço.

## Pagamentos e custos
A primeira versão deve usar activação manual após confirmação do pagamento, sem integrar gateway nem criar custos de transacção/serviços. Os preços e limites devem ser editáveis pela administração da plataforma. Uma integração de pagamentos fica para uma fase posterior, mediante aprovação.

## Migração do evento Kiany & Julieta
A migração atribui os dados existentes ao evento slug `kiany-julieta` e associa o administrador actual como owner desse evento. Nenhum convidado ou registo de check-in deve ser apagado ou misturado.

## Sequência de implementação
1. Fundamento multi-tenant no Supabase, com RLS e RPC de check-in limitada ao evento.
2. Contexto do evento na autenticação, painel e portaria.
3. Definições persistentes do evento e personalização do convite (sem depender apenas de localStorage).
4. Área global Laço para clientes, planos, pagamentos e suspensão/activação.
5. Página pública/partilha de convites e links próprios por evento.
6. Testes de isolamento entre dois eventos, permissões admin/gate, expiração de acesso e regressão do evento Kiany & Julieta.

## Regra de publicação
Esta branch é de desenvolvimento. Não aplicar a migração ao Supabase de produção, não fazer merge em main e não publicar em produção até os passos de frontend e os testes de isolamento estarem concluídos e aprovados.
