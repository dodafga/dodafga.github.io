// supabase/functions/drive-cleanup/index.ts  (TEMPORARY — 用完即刪)
// 用途：清掉本次測試在 查驗助手/V2/2026-12-08/ 下建立的測試資料夾。
// 只允許在 ROOT 底下、指定日期資料夾內，依名稱清單把資料夾移入垃圾桶。

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const ROOT_ID = "1Yo206w458erPjzUeerM5HKD0i4LudG3N"; // 查驗助手
const V2_NAME = "V2";

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b, null, 2), {
    status: s,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function env(n: string): string {
  const v = Deno.env.get(n);
  if (!v) throw new Error("MISSING_ENV:" + n);
  return v.trim();
}

async function token(): Promise<string> {
  const body = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"),
    client_secret: env("GOOGLE_CLIENT_SECRET"),
    refresh_token: env("GOOGLE_REFRESH_TOKEN"),
    grant_type: "refresh_token",
  });
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error("TOKEN_FAIL:" + (j.error || r.status));
  return j.access_token;
}

function q(s: string) { return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }

async function listFolders(t: string, name: string, parent: string) {
  const query =
    `name = '${q(name)}' and '${q(parent)}' in parents ` +
    `and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const r = await fetch(
    "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(query) +
    "&fields=files(id,name)&pageSize=50&supportsAllDrives=true&includeItemsFromAllDrives=true",
    { headers: { Authorization: "Bearer " + t } },
  );
  const j = await r.json();
  return (j.files || []).map((f: any) => ({ id: f.id, name: f.name }));
}

async function trash(t: string, id: string) {
  const r = await fetch(
    "https://www.googleapis.com/drive/v3/files/" + id + "?supportsAllDrives=true",
    { method: "PATCH", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }) },
  );
  return r.ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const t = await token();
    const url = new URL(req.url);
    const date = url.searchParams.get("date") || "2026-12-08";
    const names = (url.searchParams.get("names") || "").split(",").map((s) => s.trim()).filter(Boolean);

    // 找 V2
    const v2 = await listFolders(t, V2_NAME, ROOT_ID);
    if (!v2.length) return json({ ok: false, error: "找不到 V2 資料夾" }, 404);

    // 找日期資料夾
    const dates = await listFolders(t, date, v2[0].id);
    if (!dates.length) return json({ ok: false, error: "找不到日期資料夾 " + date }, 404);

    const out: any[] = [];
    for (const nm of names) {
      const found = await listFolders(t, nm, dates[0].id);
      for (const f of found) {
        const ok = await trash(t, f.id);
        out.push({ name: f.name, id: f.id, trashed: ok });
      }
      if (!found.length) out.push({ name: nm, trashed: false, note: "not found" });
    }
    return json({ ok: true, date, v2Id: v2[0].id, dateId: dates[0].id, results: out });
  } catch (e: any) {
    return json({ ok: false, error: String(e?.message || e) }, 500);
  }
});
