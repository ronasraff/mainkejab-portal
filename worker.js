export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Endpoint API untuk baca & simpan scoreboard global
    if (url.pathname === "/api/scores") {
      const headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      };

      if (request.method === "OPTIONS") {
        return new Response(null, { headers });
      }

      if (request.method === "GET") {
        const raw = await env.SCORES_KV.get("leaderboard_v1");
        const scores = raw ? JSON.parse(raw) : [];
        return new Response(JSON.stringify({ version: "1.1", scores }), { headers });
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          const name = String(body.name || "").trim().slice(0, 20);
          const state = String(body.state || "Selangor").trim().slice(0, 30);
          const rawThreads = String(body.threads || "").trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "");
          const threads = rawThreads ? "@" + rawThreads.slice(0, 30) : "";
          const score = Math.max(0, Math.min(99999, Number(body.score) || 0));

          if (!name || !threads || score <= 0) {
            return new Response(JSON.stringify({ error: "Data tidak sah" }), { status: 400, headers });
          }

          const raw = await env.SCORES_KV.get("leaderboard_v1");
          const list = raw ? JSON.parse(raw) : [];

          list.push({
            id: `v11-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            state,
            threads,
            score,
            createdAt: Date.now()
          });

          // Susun tertinggi ke terendah dan kekalkan 200 rekod teratas
          list.sort((a, b) => b.score - a.score || a.createdAt - b.createdAt);
          const trimmed = list.slice(0, 200);

          await env.SCORES_KV.put("leaderboard_v1", JSON.stringify(trimmed));
          return new Response(JSON.stringify({ ok: true, scores: trimmed }), { headers });
        } catch (err) {
          return new Response(JSON.stringify({ error: "Ralat pelayan" }), { status: 500, headers });
        }
      }
    }

    // Semua laluan lain (/, /scoreboard, aset statik) dilayan oleh Static Assets
    return env.ASSETS.fetch(request);
  }
};
