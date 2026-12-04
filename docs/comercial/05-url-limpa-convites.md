# URL limpa dos convites

## Formato canónico

```
https://[dominio]/c/[slug]
https://[dominio]/c/[slug]?token=[token-do-convidado]
```

Exemplos:
- `https://exemplo.vercel.app/c/kiany-julieta`
- `https://exemplo.vercel.app/c/kiany-julieta?token=abc123`

## Configuração

O ficheiro `vercel.json` reescreve `/c/:slug` para `convite.html?slug=:slug`, preservando a query string.

## No painel

Os botões **RSVP** e **WhatsApp** na lista de convidados devem gerar links no formato `/c/{slug}?token=...`.

Código de referência (em `index.html`, render da tabela de convidados):

```js
const slug = (activeEvent && activeEvent.slug) ? String(activeEvent.slug).trim() : '';
const rsvpUrl = new URL((slug ? ('/c/' + encodeURIComponent(slug)) : 'convite.html'), window.location.origin);
if (!slug) rsvpUrl.searchParams.set('slug', '');
rsvpUrl.searchParams.set('token', g.token);
```

## Compatibilidade

- `convite.html?slug=...` continua a funcionar
- Links antigos não quebram
