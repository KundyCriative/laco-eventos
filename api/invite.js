/**
 * Laço — página pública de convite com Open Graph server-side.
 * Os crawlers (WhatsApp, Facebook, Telegram, etc.) não executam JS;
 * esta função preenche as meta tags com dados reais do evento.
 */

const SUPABASE_URL = 'https://twrpzyopfcftxnthrqzl.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR3cnB6eW9wZmNmdHhudGhycXpsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMDg2NTIsImV4cCI6MjEwODU4NDY1Mn0.NPCIoiATAQR3Wtd0KV_46OxeJhWO8aX8V2YdtnAYtU8';

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&' + 'amp;')
    .replace(/</g, '&' + 'lt;')
    .replace(/>/g, '&' + 'gt;')
    .replace(/"/g, '&' + 'quot;')
    .replace(/'/g, '&#' + '39;');
}

function formatDate(isoDate) {
  if (!isoDate) return null;
  try {
    const d = new Date(isoDate + 'T12:00:00');
    return d.toLocaleDateString('pt-AO', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  } catch {
    return isoDate;
  }
}

function formatTime(t) {
  if (!t) return null;
  const parts = String(t).split(':');
  if (parts.length >= 2) return parts[0].padStart(2, '0') + ':' + parts[1].padStart(2, '0');
  return String(t);
}

function buildTitle(data) {
  if (data.invite_title) return data.invite_title;
  if (data.event_type === 'birthday') {
    return data.celebrant_age
      ? 'Aniversário de ' + data.couple_one + ' · ' + data.celebrant_age + ' anos'
      : 'Aniversário de ' + data.couple_one;
  }
  if (data.couple_one && data.couple_two) return data.couple_one + ' & ' + data.couple_two;
  return data.couple_one || 'Convite';
}

function buildEyebrow(data) {
  if (data.event_type === 'birthday') return 'Aniversário';
  if (data.event_type === 'engagement') return 'Noivado';
  return 'Casamento';
}

function buildDescription(data, niceDate) {
  const parts = [];
  if (niceDate) parts.push(niceDate);
  const time = formatTime(data.event_time);
  if (time) parts.push(time);
  const venue = [data.venue_name, data.city].filter(Boolean).join(', ');
  if (venue) parts.push(venue);
  if (data.invite_message && String(data.invite_message).trim()) {
    const msg = String(data.invite_message).trim().replace(/\s+/g, ' ');
    parts.push(msg.length > 120 ? msg.slice(0, 117) + '…' : msg);
  }
  return parts.join(' · ') || 'Convite especial · Laço';
}

async function fetchInvite(slug) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_public_invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + SUPABASE_ANON_KEY
    },
    body: JSON.stringify({ p_slug: slug })
  });
  if (!res.ok) {
    const text = await res.text().catch(function () { return ''; });
    throw new Error('Supabase ' + res.status + ': ' + text.slice(0, 200));
  }
  return res.json();
}

function renderNotFound(origin) {
  return '<!DOCTYPE html>\n<html lang="pt-AO">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow">\n<title>Convite não encontrado | Laço</title>\n<meta property="og:title" content="Convite não encontrado">\n<meta property="og:description" content="Este link não corresponde a nenhum evento activo.">\n<meta property="og:site_name" content="Laço">\n</head>\n<body style="margin:0;font-family:system-ui,sans-serif;background:#f2f0e9;color:#1f322c;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px">\n  <div style="max-width:380px;background:#fffefa;border:1px solid #e7e1d6;border-radius:16px;padding:36px 28px;text-align:center">\n    <h1 style="font-family:Georgia,serif;font-size:28px;color:#12372f;margin:0 0 10px">Convite não encontrado</h1>\n    <p style="color:#748078;font-size:14px;margin:0">O link que abriu não corresponde a nenhum evento activo.</p>\n  </div>\n</body>\n</html>';
}

function renderInvitePage(opts) {
  var data = opts.data;
  var slug = opts.slug;
  var origin = opts.origin;
  var canonical = opts.canonical;
  var token = opts.token;
  var title = buildTitle(data);
  var eyebrow = buildEyebrow(data);
  var niceDate = formatDate(data.event_date);
  var description = buildDescription(data, niceDate);
  var theme = data.theme || {};
  var primary = theme.primary || '#183b35';
  var ogImage = origin + '/og-default.svg';
  var clientUrl = token
    ? origin + '/convite.html?slug=' + encodeURIComponent(slug) + '&token=' + encodeURIComponent(token)
    : origin + '/convite.html?slug=' + encodeURIComponent(slug);
  var venueParts = [data.venue_name, data.venue_address, data.city].filter(Boolean);
  var niceTime = formatTime(data.event_time);

  var html = '';
  html += '<!DOCTYPE html>\n<html lang="pt-AO">\n<head>\n';
  html += '<meta charset="utf-8">\n';
  html += '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n';
  html += '<meta name="theme-color" content="' + escapeHtml(primary) + '">\n';
  html += '<meta name="robots" content="noindex, nofollow">\n';
  html += '<title>' + escapeHtml(title) + ' | Laço</title>\n';
  html += '<meta property="og:type" content="website">\n';
  html += '<meta property="og:site_name" content="Laço">\n';
  html += '<meta property="og:title" content="' + escapeHtml(title) + '">\n';
  html += '<meta property="og:description" content="' + escapeHtml(description) + '">\n';
  html += '<meta property="og:url" content="' + escapeHtml(canonical) + '">\n';
  html += '<meta property="og:locale" content="pt_AO">\n';
  html += '<meta property="og:image" content="' + escapeHtml(ogImage) + '">\n';
  html += '<meta property="og:image:type" content="image/svg+xml">\n';
  html += '<meta property="og:image:alt" content="' + escapeHtml(title) + '">\n';
  html += '<meta name="twitter:card" content="summary_large_image">\n';
  html += '<meta name="twitter:title" content="' + escapeHtml(title) + '">\n';
  html += '<meta name="twitter:description" content="' + escapeHtml(description) + '">\n';
  html += '<meta name="twitter:image" content="' + escapeHtml(ogImage) + '">\n';
  html += '<meta name="description" content="' + escapeHtml(description) + '">\n';
  html += '<link rel="canonical" href="' + escapeHtml(canonical) + '">\n';
  html += '<link rel="stylesheet" href="' + escapeHtml(origin) + '/laco-ux.css?v=20261204og">\n';
  html += '<style>body{margin:0;background:#f2f0e9;font-family:system-ui,sans-serif;color:#1f322c}.wrap{min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:40px 18px}.card{width:min(100%,520px);background:#fffefa;border:1px solid #e4dccb;border-radius:24px;padding:48px 32px;text-align:center;box-shadow:0 26px 76px rgba(29,58,45,.13)}.eyebrow{font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#987642;font-weight:700;margin-bottom:18px}.title{font-family:Georgia,serif;font-size:clamp(34px,8vw,48px);line-height:1.08;color:' + escapeHtml(primary) + ';margin:0 0 8px}.sub{color:#748078;font-size:14px;margin:0 0 28px}.line{width:40px;height:1px;background:#b99558;margin:0 auto 28px}.detail{padding:12px 0;border-bottom:1px solid rgba(226,232,227,.7)}.detail:last-child{border-bottom:0}.detail span{display:block;font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:#748078;font-weight:700}.detail strong{display:block;margin-top:4px;font-size:16px}.detail strong.date{font-family:Georgia,serif;font-size:22px;color:' + escapeHtml(primary) + '}.msg{font-size:15px;line-height:1.7;color:#4a5c55;font-style:italic;margin:18px 0 0}.cta{margin-top:28px}.cta a{display:inline-block;padding:14px 22px;border-radius:12px;background:#12372f;color:#fff;text-decoration:none;font-weight:700}.foot{margin-top:36px;font-size:11px;color:#87938c}</style>\n';
  html += '</head>\n<body>\n<div class="wrap">\n<article class="card">\n';
  html += '<div class="eyebrow">' + escapeHtml(eyebrow) + '</div>\n';
  html += '<h1 class="title">' + escapeHtml(title) + '</h1>\n';
  html += '<p class="sub">' + (data.event_type === 'engagement' ? 'Celebram o noivado' : data.event_type === 'birthday' ? '' : 'Têm a honra de convidar') + '</p>\n';
  html += '<div class="line"></div>\n';
  if (niceDate) html += '<div class="detail"><span>Data</span><strong class="date">' + escapeHtml(niceDate) + '</strong></div>\n';
  if (niceTime) html += '<div class="detail"><span>Hora</span><strong>' + escapeHtml(niceTime) + '</strong></div>\n';
  if (venueParts.length) html += '<div class="detail"><span>Local</span><strong>' + escapeHtml(venueParts.join(' · ')) + '</strong></div>\n';
  if (data.invite_message && String(data.invite_message).trim()) html += '<p class="msg">' + escapeHtml(String(data.invite_message).trim()) + '</p>\n';
  html += '<div class="cta"><a href="' + escapeHtml(clientUrl) + '">Abrir convite interactivo</a></div>\n';
  html += '</article>\n<p class="foot">Feito com Laço</p>\n</div>\n';
  html += '<script>(function(){var ua=navigator.userAgent||"";var isBot=/bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|twitterbot|linkedinbot|embedly|quora|pinterest|discord|preview/i.test(ua);if(!isBot){window.location.replace(' + JSON.stringify(clientUrl) + ');}})();<\/script>\n';
  html += '</body>\n</html>';
  return html;
}

module.exports = async function handler(req, res) {
  try {
    var url = new URL(req.url, 'https://' + (req.headers.host || 'localhost'));
    var slug = (url.searchParams.get('slug') || '').trim().toLowerCase();
    var token = (url.searchParams.get('token') || '').trim() || null;

    var proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    var host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    var origin = proto + '://' + host;

    if (!slug) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.end(renderNotFound(origin));
      return;
    }

    var canonical = token
      ? origin + '/c/' + encodeURIComponent(slug) + '?token=' + encodeURIComponent(token)
      : origin + '/c/' + encodeURIComponent(slug);

    var data;
    try {
      data = await fetchInvite(slug);
    } catch (err) {
      console.error('invite fetch error', err);
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(renderNotFound(origin));
      return;
    }

    if (!data || !data.ok) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.end(renderNotFound(origin));
      return;
    }

    var html = renderInvitePage({ data: data, slug: slug, origin: origin, canonical: canonical, token: token });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.end(html);
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Erro ao carregar o convite.');
  }
};
