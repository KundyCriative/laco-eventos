import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const configuredOrigin = Deno.env.get("LACO_ALLOWED_ORIGIN") || "https://laco-eventos.vercel.app";
const allowedOrigins = new Set([
  configuredOrigin,
  "https://laco-eventos.vercel.app",
  "https://kiany-julieta.vercel.app",
]);
function corsFor(request: Request) {
  const origin = request.headers.get("Origin") || configuredOrigin;
  const allowed = allowedOrigins.has(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : configuredOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const reply = (request: Request, status: number, payload: Record<string, unknown>) =>
  new Response(JSON.stringify(payload), { status, headers: { ...corsFor(request), "Content-Type": "application/json" } });

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsFor(request) });
  if (request.method !== "POST") return reply(request, 405, { error: "Método não permitido." });

  const authorization = request.headers.get("Authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serverKey = Deno.env.get(["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_"));
  if (!authorization || !url || !anonKey || !serverKey) return reply(request, 401, { error: "Configuração do servidor incompleta." });

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(url, serverKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return reply(request, 401, { error: "Sessão inválida." });
  const role = auth.user.app_metadata?.role;
  if (role !== "admin" && role !== "platform_admin") return reply(request, 403, { error: "Acesso reservado à administração Laço." });

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return reply(request, 400, { error: "Pedido inválido." }); }
  if (body.action === "delete-event") {
    const eventId = String(body.event_id ?? "").trim();
    const confirmation = String(body.confirm_slug ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId) || !confirmation) {
      return reply(request, 400, { error: "Evento e confirmação são obrigatórios." });
    }
    const { data: event, error: lookupError } = await serviceClient
      .from("events").select("id,slug").eq("id", eventId).maybeSingle();
    if (lookupError) return reply(request, 500, { error: "Não foi possível validar o evento." });
    if (!event) return reply(request, 404, { error: "Evento não encontrado." });
    if (event.slug !== confirmation) {
      return reply(request, 400, { error: "O endereço de confirmação não corresponde ao evento." });
    }
    const { data: deleted, error: deleteError } = await serviceClient
      .from("events").delete().eq("id", eventId).select("id").maybeSingle();
    if (deleteError) return reply(request, 500, { error: "Não foi possível eliminar o evento." });
    if (!deleted) return reply(request, 409, { error: "O evento já não existe ou não pôde ser eliminado." });
    return reply(request, 200, { success: true, event_id: eventId, slug: event.slug, message: "Evento e dados associados eliminados. A conta do cliente foi mantida." });
  }

  if (body.action === "list-existing-clients") {
    const clients: { email: string }[] = [];
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await serviceClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return reply(request, 500, { error: "Não foi possível carregar os clientes." });
      const users = data.users || [];
      for (const user of users) {
        const userRole = user.app_metadata?.role;
        const isCurrentAdmin = user.id === auth.user.id;
        const isClient = userRole !== "admin" && userRole !== "platform_admin";
        if (user.email && (isClient || isCurrentAdmin)) {
          clients.push({
            email: user.email,
            label: isCurrentAdmin ? user.email + " (a tua conta administrativa)" : user.email,
          });
        }
      }
      if (users.length < 1000) break;
    }
    return reply(request, 200, { success: true, clients: clients.sort((a,b) => a.email.localeCompare(b.email)) });
  }

  if (body.action === "create-event-existing") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const slug = String(body.slug ?? "").trim().toLowerCase();
    const first = String(body.couple_one ?? "").trim();
    const second = String(body.couple_two ?? "").trim();
    const eventType = String(body.event_type ?? "wedding").trim();
    const celebrantAge = body.celebrant_age == null || body.celebrant_age === "" ? null : Number(body.celebrant_age);
    const plan = String(body.plan_code ?? "starter").trim();
    const price = Number(body.price_amount ?? 0);
    const currency = String(body.currency ?? "AOA").trim().toUpperCase();
    const expires = body.expires_at ? String(body.expires_at) : null;
    if (!email.includes("@") || !/^[a-z0-9-]{3,48}$/.test(slug) || !first ||
        (eventType !== "birthday" && !second) || !["wedding","engagement","birthday"].includes(eventType) ||
        !Number.isFinite(price) || price < 0 || !["AOA","USD","EUR"].includes(currency) ||
        (eventType === "birthday" && celebrantAge !== null && (!Number.isInteger(celebrantAge) || celebrantAge < 1 || celebrantAge > 120))) {
      return reply(request, 400, { error: "Email, endereço, nomes, tipo de evento e preço devem ser válidos." });
    }
    let existingUser: { id: string; email?: string } | null = null;
    for (let page = 1; page <= 20 && !existingUser; page++) {
      const { data, error } = await serviceClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return reply(request, 500, { error: "Não foi possível validar a conta do cliente." });
      existingUser = (data.users || []).find(user => user.email?.toLowerCase() === email) || null;
      if ((data.users || []).length < 1000) break;
    }
    if (!existingUser) return reply(request, 404, { error: "Não existe uma conta com este email. Nenhuma conta foi criada." });
    const existingRole = String((existingUser as any).app_metadata?.role || "");
    if (["admin","platform_admin"].includes(existingRole) && existingUser.id !== auth.user.id) {
      return reply(request, 400, { error: "Só podes associar eventos à tua própria conta administrativa, não a outra conta administrativa." });
    }
    const { data: eventId, error: eventError } = await userClient.rpc("platform_create_event", {
      p_owner_user_id: existingUser.id,
      p_slug: slug, p_couple_one: first, p_couple_two: second,
      p_plan_code: plan, p_price_amount: price, p_currency: currency, p_expires_at: expires,
      p_event_type: eventType, p_celebrant_age: eventType === "birthday" ? celebrantAge : null,
    });
    if (eventError || !eventId) return reply(request, 400, { error: eventError?.message || "Não foi possível criar o evento." });
    return reply(request, 201, { success: true, event_id: eventId, email, slug, message: "Evento criado para a conta existente." });
  }

  if (body.action !== "create-couple") return reply(request, 400, { error: "Operação desconhecida." });

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const slug = String(body.slug ?? "").trim().toLowerCase();
  const first = String(body.couple_one ?? "").trim();
  const second = String(body.couple_two ?? "").trim();
  const eventType = String(body.event_type ?? "wedding").trim();
  const celebrantAge = body.celebrant_age == null || body.celebrant_age === "" ? null : Number(body.celebrant_age);
  const plan = String(body.plan_code ?? "starter").trim();
  const price = Number(body.price_amount ?? 0);
  const currency = String(body.currency ?? "AOA").trim().toUpperCase();
  const expires = body.expires_at ? String(body.expires_at) : null;
  if (!email.includes("@") || password.length < 12 || !/^[a-z0-9-]{3,48}$/.test(slug) || !first || (eventType !== "birthday" && !second) || !["wedding","engagement","birthday"].includes(eventType) ||
      !Number.isFinite(price) || price < 0 || !["AOA", "USD", "EUR"].includes(currency)) {
    return reply(request, 400, { error: "Email, palavra-passe (mínimo 12 caracteres), nomes, endereço e preço devem ser válidos." });
  }

  const { data: created, error: createError } = await serviceClient.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { role: "client" },
    user_metadata: { account_type: "wedding_owner" },
  });
  if (createError || !created.user) return reply(request, 400, { error: createError?.message || "Não foi possível criar a conta." });

  const { data: eventId, error: eventError } = await userClient.rpc("platform_create_event", {
    p_owner_user_id: created.user.id,
    p_slug: slug, p_couple_one: first, p_couple_two: second,
    p_plan_code: plan, p_price_amount: price, p_currency: currency, p_expires_at: expires,
    p_event_type: eventType, p_celebrant_age: eventType === "birthday" ? celebrantAge : null,
  });
  if (eventError || !eventId) {
    await serviceClient.auth.admin.deleteUser(created.user.id);
    return reply(request, 400, { error: eventError?.message || "Não foi possível criar o evento." });
  }
  return reply(request, 201, { success: true, event_id: eventId, email, slug, message: "Conta criada. Entregue a palavra-passe inicial ao casal por um canal seguro." });
});
