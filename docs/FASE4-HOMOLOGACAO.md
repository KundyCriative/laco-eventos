# Fase 4 — Homologação operacional

## Estado inicial da auditoria (2026-12-04)

Auditoria de leitura à versão de produção e ao código da branch principal. Nenhuma alteração foi aplicada à base de dados nesta etapa.

### Confirmado

- As tabelas principais `events`, `event_members`, `event_subscriptions`, `guests` e `checkin_logs` têm RLS activo.
- As políticas de convidados permitem leitura apenas a utilizadores autenticados com papel associado ao evento; não existe política anónima de acesso directo.
- A portaria autentica o utilizador, valida a associação ao evento e verifica o acesso activo antes de carregar convidados.
- A leitura QR, leitura de imagem e pesquisa manual estão implementadas.
- O RPC `process_event_checkin` valida papel e acesso ao evento, bloqueia concorrência por convidado com `FOR UPDATE`, verifica quota e usa um identificador de idempotência.
- Existe índice único para `checkin_uuid`.
- O service worker guarda apenas o shell estático; não guarda respostas de API nem dados pessoais.
- O logout da portaria limpa as caches locais de convidados de todos os eventos utilizados naquele dispositivo.

### Limitação importante — modo offline

A portaria carrega uma cópia local dos convidados para consulta, mas bloqueia deliberadamente o registo de entradas quando não há ligação à base central. Portanto, a versão actual **não faz check-in offline nem sincronização posterior**. Esta protecção evita admitir a mesma pessoa em duas portarias desconectadas sem controlo central.

Não activar uma fila offline multi-dispositivo sem uma estratégia explícita de reconciliação e comunicação do risco de duplicação.

### Correcção proposta nesta fase

A portaria passa a guardar na sessão do separador o identificador da operação enquanto a resposta do servidor for incerta. Uma repetição do mesmo check-in reutiliza o identificador e permite ao RPC devolver o resultado anterior em vez de somar novamente as entradas. A chave é separada por evento, convidado e quantidade e é removida após confirmação. O uso de sessionStorage evita que duas portarias abertas em separadores diferentes partilhem a mesma chave. Se o armazenamento não estiver disponível, o check-in é bloqueado por segurança.

### Homologação pendente

- Testar em dois dispositivos autenticados no mesmo evento.
- Testar o mesmo QR em sequência e confirmar bloqueio por quota.
- Simular perda de ligação após envio e repetir a mesma operação para validar idempotência.
- Testar pesquisa manual e leitura pela galeria.
- Confirmar que utilizador de outro evento não consegue consultar nem registar entradas.
- Testar a experiência em Android e iOS, incluindo permissões da câmara.
- Validar relatórios e exportação com dados reais de teste.
- Fazer um ensaio controlado de recuperação de sessão/cache.

## Política de segurança

- Não guardar dados pessoais no service worker.
- Não permitir escrita anónima em `guests` ou `checkin_logs`.
- Não considerar check-in offline como concluído antes de o servidor confirmar a entrada.
- Não alterar o schema de produção sem necessidade comprovada e aprovação explícita.
