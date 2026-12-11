// Crea una cuenta ya confirmada solo para los mails cargados en cc_miembros (Elias y Dana).
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return res(405, { error: "Método no permitido" });
  let b: any; try { b = await req.json(); } catch { return res(400, { error: "Datos inválidos" }); }
  const email = String(b?.email ?? "").trim().toLowerCase(), password = String(b?.password ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 8) return res(400, { error: "Revisá el mail y la contraseña (mínimo 8 caracteres)." });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: m, error: e1 } = await admin.from("cc_miembros").select("email").eq("email", email).maybeSingle();
  if (e1) return res(500, { error: "No se pudo revisar el mail." });
  if (!m) return res(403, { error: "Ese mail no está habilitado. Pedile a Elias que lo revise." });
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return res(400, { error: /already|registered|exists/i.test(error.message) ? "Ese mail ya tiene cuenta. Entrá con tu contraseña." : "No se pudo crear la cuenta." });
  return res(200, { ok: true });
});
