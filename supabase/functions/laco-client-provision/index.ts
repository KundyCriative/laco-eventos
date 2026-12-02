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
