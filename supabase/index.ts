// Edge Function: tukar kode spesial menjadi token login sekali pakai.
// Kode dan email disimpan di Secrets Supabase, tidak ada di repo.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const code = String((await req.json()).code ?? "").trim().toLowerCase();

    // Maksimal 5 percobaan salah per 15 menit (berlaku untuk semua orang).
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error: limitError } = await db.from("quick_login_fail")
      .select("*", { count: "exact", head: true }).gte("at", since);
    if (limitError) throw limitError;
    if ((count ?? 0) >= 5) return reply({ error: "Terlalu banyak percobaan. Coba lagi 15 menit." });

    const match = ["SUPER", "ADMIN"].find((r) => {
      const saved = (Deno.env.get(`CODE_${r}`) ?? "").trim().toLowerCase();
      return saved !== "" && saved === code;
    });
    if (!match) {
      await db.from("quick_login_fail").insert({});
      return reply({ error: "Kode salah." });
    }

    const email = (Deno.env.get(`EMAIL_${match}`) ?? "").trim().toLowerCase();
    if (!email) return reply({ error: `Secret EMAIL_${match} belum diisi.` });
    const { data: profile } = await db.from("profiles").select("role,blocked").eq("email", email).maybeSingle();
    if (!profile || profile.blocked || !["admin", "super_admin"].includes(profile.role)) {
      return reply({ error: !profile ? `EMAIL_${match} tidak cocok dengan akun mana pun.` : `Akun EMAIL_${match} berperan "${profile.role}", bukan admin aktif.` });
    }
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
    if (error) throw error;
    return reply({ token_hash: data.properties.hashed_token });
  } catch (e) {
    console.error(e);
    return reply({ error: "Server gagal memproses." }, 500);
  }
});
