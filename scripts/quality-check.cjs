#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = process.cwd();
const pages = ['index.html', 'portaria.html', 'laco-admin.html', 'convite.html'];
const failures = [];
let checkedScripts = 0;

function fail(message) {
  failures.push(message);
  console.error('✗ ' + message);
}

for (const page of pages) {
  const file = path.join(root, page);
  if (!fs.existsSync(file)) {
    fail('Ficheiro obrigatório em falta: ' + page);
    continue;
  }

  const html = fs.readFileSync(file, 'utf8');
  const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];

  scriptTags.forEach((match, index) => {
    if (/\bsrc\s*=/.test(match[1])) return;
    const source = match[2].trim();
    if (!source) return;
    checkedScripts += 1;
    try {
      new vm.Script(source, { filename: page + '#inline-script-' + (index + 1) });
    } catch (error) {
      fail(page + ' — erro de sintaxe no script inline ' + (index + 1) + ': ' + error.message);
    }
  });
}

const manifestPath = path.join(root, 'manifest.json');
try {
  JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  console.log('✓ manifest.json é JSON válido');
} catch (error) {
  fail('manifest.json inválido: ' + error.message);
}

const checks = [
  ['portaria.html', ['window.toggleCamera', 'window.inspectGuest', 'window.searchGuests', 'window.confirmCheckin', "const rpcName = 'process_event_checkin'", "query = query.eq('event_id', activeEventId)"]],
  ['laco-admin.html', ['id="createForm"', 'id="existingEventForm"', 'sb.auth.onAuthStateChange']],
  ['convite.html', ["rpc('get_public_invite'", "rpc('submit_public_rsvp'"]],
  ['index.html', ['class="app"', 'supabase']]
];

for (const [page, markers] of checks) {
  if (!fs.existsSync(page)) continue;
  const content = fs.readFileSync(page, 'utf8');
  for (const marker of markers) {
    if (!content.includes(marker)) fail(page + ' — marcador essencial ausente: ' + marker);
  }
}

const serviceWorkerPath = path.join(root, 'sw.js');
if (!fs.existsSync(serviceWorkerPath)) {
  fail('sw.js em falta');
} else {
  const serviceWorker = fs.readFileSync(serviceWorkerPath, 'utf8');
  for (const marker of ["laco-events-shell-v6", "SHELL_PATHS.has(url.pathname)", "url.origin !== self.location.origin", "request.method !== 'GET'"]) {
    if (!serviceWorker.includes(marker)) fail('sw.js — protecção/cache ausente: ' + marker);
  }
  if (/\/rest\/v1\/|\/auth\/v1\//.test(serviceWorker)) {
    console.log('✓ service worker não implementa cache dedicado para endpoints Supabase');
  }
}

const portaria = fs.readFileSync(path.join(root, 'portaria.html'), 'utf8');
if (/\bprocess_checkin\b|\blegacyMode\b/.test(portaria)) {
  fail('portaria.html — caminho de check-in legado não permitido; exigir associação ao evento');
} else {
  console.log('✓ Portaria exige contexto de evento e RPC actual');
}


// Portaria regression guards: these assertions protect the security boundaries
// that can be verified statically without logging into production or mutating data.
const portariaGuards = [
  ["membership lookup is bound to the authenticated user", /\.eq\('user_id', user\.id\)/],
  ["only supported event roles are accepted", /\['owner','admin','gate'\]\.includes\(x\.role\)/],
  ["requested event must belong to the user's memberships", /memberships\.find\(x => x\.event_id === requestedEventId\)/],
  ["guest list is scoped to the active event", /query\.eq\('event_id', activeEventId\)/],
  ["check-in is blocked when offline", /if\s*\(!sb\s*\|\|\s*!navigator\.onLine\)/],
  ["check-in RPC receives the active event ID", /p_event_id\s*:\s*activeEventId/],
  ["check-in uses a stable per-tab idempotency key", /sessionStorage\.getItem\(pendingKey\)[\s\S]*?sessionStorage\.setItem\(pendingKey, checkinUuid\)/],
  ["check-in uses the current server RPC", /const rpcName = 'process_event_checkin'/]
];
for (const [description, pattern] of portariaGuards) {
  if (!pattern.test(portaria)) fail('Portaria — ' + description);
  else console.log('✓ Portaria — ' + description);
}
if (/process_checkin|legacyMode/.test(portaria)) {
  fail('Portaria — caminho de check-in legado detectado');
}

const admin = fs.readFileSync(path.join(root, 'laco-admin.html'), 'utf8');
const provisionFunction = fs.readFileSync(path.join(root, 'supabase/functions/laco-client-provision/index.ts'), 'utf8');
if (admin.includes('platform_set_event_type')) {
  fail('laco-admin.html — criação de evento ainda depende de uma segunda chamada');
} else {
  console.log('✓ Criação de evento sem segunda chamada de actualização');
}
if (!admin.includes('action:"delete-event"') || !admin.includes('function deleteEvent(event)') ||
    !provisionFunction.includes('body.action === "delete-event"') ||
    !provisionFunction.includes('confirm_slug')) {
  fail('Eliminação de evento — falta confirmação no painel ou validação no servidor');
} else {
  console.log('✓ Eliminação de evento protegida por confirmação no servidor');
}

const eventTypeHandlers = [...admin.matchAll(/\$\(["']eventType["']\)\.addEventListener\(["']change["']/g)].length;
if (eventTypeHandlers !== 1) {
  fail('laco-admin.html — esperado 1 listener change para eventType; encontrado ' + eventTypeHandlers);
} else {
  console.log('✓ listener do tipo de evento não está duplicado');
}

console.log('Scripts inline analisados: ' + checkedScripts);
if (failures.length) {
  console.error('\nVerificação falhou com ' + failures.length + ' problema(s).');
  process.exit(1);
}
console.log('Verificação estrutural concluída sem erros.');
