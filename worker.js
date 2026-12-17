export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Sesi asas (jika ada panggilan /api/session)
    if (url.pathname === "/api/session") {
      return jsonResponse({ ok: true, ts: Date.now() });
    }

    // 2. Live Scoreboard: TAP KILAT (/api/scores)
    if (url.pathname === "/api/scores") {
      return handleLeaderboard(request, env, "scores:tap-kilat", (a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.timeMs || 0) - (b.timeMs || 0);
      });
    }

    // 3. Live Scoreboard: SAMBUNG JE (/api/sambung-je/scores)
    if (url.pathname === "/api/sambung-je/scores") {
      return handleLeaderboard(request, env, "scores:sambung-je", (a, b) => {
        if ((b.level || 0) !== (a.level || 0)) return (b.level || 0) - (a.level || 0);
        if (b.score !== a.score) return b.score - a.score;
        return (a.timeMs || 0) - (b.timeMs || 0);
      });
    }

    // 4. Live Scoreboard: KATA 5 (/api/kata5/scores)
    if (url.pathname === "/api/kata5/scores") {
      return handleLeaderboard(request, env, "scores:kata5", (a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.timeMs || 0) - (b.timeMs || 0);
      });
    }

    // 4b. Live Scoreboard: LIBAS (/api/libas/scores)
    if (url.pathname === "/api/libas/scores") {
      return handleLeaderboard(request, env, "scores:libas", (a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if ((b.wave || 0) !== (a.wave || 0)) return (b.wave || 0) - (a.wave || 0);
        return (b.kills || 0) - (a.kills || 0);
      });
    }

    // 4c. Live Scoreboard: PARKIR (/api/parkir/scores) - Masa terpantas (ascending)
    if (url.pathname === "/api/parkir/scores") {
      return handleLeaderboard(request, env, "scores:parkir", (a, b) => {
        const aTime = Number(a.timeMs || a.time || 0);
        const bTime = Number(b.timeMs || b.time || 0);
        if (aTime !== bTime) return aTime - bTime;
        return (a.attempts || 1) - (b.attempts || 1);
      });
    }

    // 5. Hidangkan fail HTML / aset portal (index.html, tap-kilat.html, sambung-je.html, kata5/index.html, libas/index.html, parkir/index.html)
    return env.ASSETS.fetch(request);
  }
};

async function handleLeaderboard(request, env, kvKey, sortFn) {
  if (!env.SCORES_KV) {
    return jsonResponse({ ok: false, error: "SCORES_KV tidak disambung", scores: [] }, 500);
  }

  if (request.method === "GET") {
    const raw = await env.SCORES_KV.get(kvKey);
    const scores = raw ? JSON.parse(raw) : [];
    return jsonResponse(scores);
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const raw = await env.SCORES_KV.get(kvKey);
      let scores = raw ? JSON.parse(raw) : [];

      const entry = {
        name: String(body.name || "Pemain").trim().slice(0, 24),
        state: String(body.state || "Malaysia").trim().slice(0, 24),
        threads: String(body.threads || "").trim().replace(/^@+/, "").slice(0, 30),
        score: Number(body.score || 0),
        level: Number(body.level || 0),
        wave: Number(body.wave || 0),
        kills: Number(body.kills || 0),
        attempts: Number(body.attempts || 1),
        timeMs: Number(body.timeMs ?? body.time ?? 0),
        mode: body.mode === "practice" ? "practice" : "daily",
        date: new Date().toISOString()
      };

      scores.push(entry);
      scores.sort(sortFn);
      scores = scores.slice(0, 50);

      await env.SCORES_KV.put(kvKey, JSON.stringify(scores));
      return jsonResponse({ ok: true, scores });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }
  }

  return jsonResponse({ ok: false, error: "Method tidak dibenarkan" }, 405);
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}
