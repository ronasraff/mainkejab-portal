// Cloudflare Worker untuk portal mainkejab.my
// Menguruskan API skor semua game (termasuk CILOK MALAM) dan menghidangkan aset statik.

export default {
  async fetch(request, env) {
    try {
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

      // 4c. Live Scoreboard: PARKIR (/api/parkir/scores) - Point tertinggi (descending)
      if (url.pathname === "/api/parkir/scores") {
        return handleLeaderboard(request, env, "scores:parkir", (a, b) => {
          if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
          return (a.timeMs || 0) - (b.timeMs || 0);
        });
      }

      // 4d. Live Scoreboard: CILOK MALAM (/api/cilokmalam/scores) - Game 3D Pertama
      if (url.pathname === "/api/cilokmalam/scores") {
        return handleLeaderboard(request, env, "scores:cilok-malam", (a, b) => {
          if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
          if ((b.distance || 0) !== (a.distance || 0)) return (b.distance || 0) - (a.distance || 0);
          return (b.nearMiss || 0) - (a.nearMiss || 0);
        });
      }

      // 5. Hidangkan fail HTML / aset portal (index.html, tap-kilat.html, sambung-je.html, kata5/index.html, libas/index.html, parkir/index.html, cilok-malam/index.html)
      return env.ASSETS.fetch(request);
    } catch (err) {
      return jsonResponse({ ok: false, error: err && err.message ? err.message : "Ralat Worker" }, 500);
    }
  }
};

// Pengendali umum GET & POST skor ke Cloudflare KV (SCORES_KV)
async function handleLeaderboard(request, env, kvKey, sortFn) {
  if (!env.SCORES_KV) {
    return jsonResponse({ ok: false, error: "SCORES_KV tidak disambung", scores: [] }, 500);
  }

  if (request.method === "GET") {
    try {
      const raw = await env.SCORES_KV.get(kvKey);
      const scores = raw ? JSON.parse(raw) : [];
      return jsonResponse(scores);
    } catch (err) {
      return jsonResponse({ ok: false, error: "Gagal membaca skor KV: " + err.message, scores: [] }, 500);
    }
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const raw = await env.SCORES_KV.get(kvKey);
      let scores = raw ? JSON.parse(raw) : [];

      const safeScore = Math.max(0, Math.min(100000000, Number(body.score || 0) || 0));
      const safeDistance = Math.max(0, Math.min(10000000, Number(body.distance || 0) || 0));
      const safeNearMiss = Math.max(0, Math.min(100000, Number(body.nearMiss || 0) || 0));

      const entry = {
        name: String(body.name || "Pemain").trim().slice(0, 24) || "Pemain",
        state: String(body.state || "Malaysia").trim().slice(0, 24) || "Malaysia",
        threads: String(body.threads || "").trim().replace(/^@+/, "").slice(0, 30),
        score: safeScore,
        distance: safeDistance,
        nearMiss: safeNearMiss,
        level: Number(body.level || 0) || 0,
        wave: Number(body.wave || 0) || 0,
        kills: Number(body.kills || 0) || 0,
        attempts: Number(body.attempts || 1) || 1,
        timeMs: Number(body.timeMs ?? body.time ?? 0) || 0,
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

// Pembantu respons JSON tanpa cache supaya leaderboard sentiasa segar
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}
