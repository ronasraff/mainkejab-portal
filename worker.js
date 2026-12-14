export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = isAllowedOrigin(origin) ? origin : "https://mainkejab.my";

    const headers = {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    // 1. Jana token sesi sekali guna apabila pemain tekan MULA MAIN (TAP KILAT)
    if (url.pathname === "/api/session" && request.method === "POST") {
      if (origin && !isAllowedOrigin(origin)) {
        return new Response(JSON.stringify({ error: "Origin tidak dibenarkan" }), { status: 403, headers });
      }

      try {
        const body = await request.json();
        const name = String(body.name || "").trim().slice(0, 20);
        const state = String(body.state || "Selangor").trim().slice(0, 30);
        const rawThreads = String(body.threads || "").trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "");
        const threads = rawThreads ? "@" + rawThreads.slice(0, 30) : "";

        if (!name || !threads) {
          return new Response(JSON.stringify({ error: "Profil tidak lengkap" }), { status: 400, headers });
        }

        const token = crypto.randomUUID();
        const sessionData = {
          name,
          state,
          threads,
          startedAt: Date.now()
        };

        // Simpan token sementara selama 120 saat
        await env.SCORES_KV.put(`sess:${token}`, JSON.stringify(sessionData), { expirationTtl: 120 });

        return new Response(JSON.stringify({ ok: true, token }), { headers });
      } catch (err) {
        return new Response(JSON.stringify({ error: "Gagal jana sesi" }), { status: 500, headers });
      }
    }

    // 2. Endpoint API untuk baca & simpan scoreboard global TAP KILAT
    if (url.pathname === "/api/scores") {
      if (request.method === "GET") {
        const raw = await env.SCORES_KV.get("leaderboard_v1");
        const scores = raw ? JSON.parse(raw) : [];
        const deduped = deduplicateBestScores(scores);
        return new Response(JSON.stringify({ version: "1.1", scores: deduped }), { headers });
      }

      if (request.method === "POST") {
        if (origin && !isAllowedOrigin(origin)) {
          return new Response(JSON.stringify({ error: "Origin tidak dibenarkan" }), { status: 403, headers });
        }

        try {
          const body = await request.json();
          const token = String(body.token || "").trim();
          const score = Math.floor(Number(body.score) || 0);

          if (!token || score <= 0 || score % 10 !== 0) {
            return new Response(JSON.stringify({ error: "Permintaan tidak sah" }), { status: 400, headers });
          }

          // Sahkan token sesi wujud dalam KV
          const sessionRaw = await env.SCORES_KV.get(`sess:${token}`);
          if (!sessionRaw) {
            return new Response(JSON.stringify({ error: "Sesi tidak sah atau tamat tempoh" }), { status: 403, headers });
          }

          // Padam token serta-merta supaya tidak boleh diguna semula (one-time use)
          await env.SCORES_KV.delete(`sess:${token}`);

          const session = JSON.parse(sessionRaw);
          const elapsedMs = Date.now() - (Number(session.startedAt) || 0);

          // Wajib sekurang-kurangnya 18 saat berlalu (game 20 saat)
          if (elapsedMs < 18000 || elapsedMs > 120000) {
            return new Response(JSON.stringify({ error: "Tempoh permainan tidak sah" }), { status: 403, headers });
          }

          const raw = await env.SCORES_KV.get("leaderboard_v1");
          const list = raw ? JSON.parse(raw) : [];

          list.push({
            id: `v11-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: session.name,
            state: session.state,
            threads: session.threads,
            score,
            createdAt: Date.now()
          });

          // Kekalkan hanya 1 skor tertinggi bagi setiap Threads username
          const trimmed = deduplicateBestScores(list).slice(0, 200);

          await env.SCORES_KV.put("leaderboard_v1", JSON.stringify(trimmed));
          return new Response(JSON.stringify({ ok: true, scores: trimmed }), { headers });
        } catch (err) {
          return new Response(JSON.stringify({ error: "Ralat pelayan" }), { status: 500, headers });
        }
      }
    }

    // 3. Endpoint API untuk baca & simpan scoreboard global SAMBUNG JE (Kunci KV berasingan)
    if (url.pathname === "/api/sambung-je/scores") {
      if (request.method === "GET") {
        const raw = await env.SCORES_KV.get("sambung_je_leaderboard_v1");
        const scores = raw ? JSON.parse(raw) : [];
        return new Response(JSON.stringify({ version: "1.0", scores: Array.isArray(scores) ? scores : [] }), { headers });
      }

      if (request.method === "POST") {
        if (origin && !isAllowedOrigin(origin)) {
          return new Response(JSON.stringify({ error: "Origin tidak dibenarkan" }), { status: 403, headers });
        }

        try {
          const body = await request.json();
          const name = String(body.name || "").trim().slice(0, 24);
          const state = String(body.state || "Selangor").trim().slice(0, 32);
          const rawThreads = String(body.threads || "").trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "");
          const threads = rawThreads ? "@" + rawThreads.slice(0, 30) : "";
          const stageId = Number(body.stageId);
          const timeMs = Math.max(500, Math.min(300000, Math.round(Number(body.timeMs) || 0)));
          const remainingMs = Math.max(0, Math.min(300000, Math.round(Number(body.remainingMs) || 0)));
          const score = Math.max(100, Math.min(3000, Math.round(Number(body.score) || 0)));

          if (!name || !threads || ![1, 2, 3, 4, 5, 6].includes(stageId)) {
            return new Response(JSON.stringify({ error: "Data SAMBUNG JE tidak sah" }), { status: 400, headers });
          }

          const raw = await env.SCORES_KV.get("sambung_je_leaderboard_v1");
          const list = raw ? JSON.parse(raw) : [];
          const playerKey = threads.toLowerCase();

          let record = list.find(
            (item) => String(item.threads || item.name || "").trim().toLowerCase() === playerKey
          );

          if (!record) {
            record = {
              id: String(body.id || `sj-${Date.now()}`),
              name,
              state,
              threads,
              stageScores: {}
            };
            list.push(record);
          } else {
            record.name = name;
            record.state = state;
            record.threads = threads;
            if (!record.stageScores) record.stageScores = {};
          }

          const prevStage = record.stageScores[stageId];
          if (
            !prevStage ||
            timeMs < prevStage.timeMs ||
            (timeMs === prevStage.timeMs && score > prevStage.score)
          ) {
            record.stageScores[stageId] = { timeMs, remainingMs, score };
          }

          list.sort((a, b) => {
            const sumA = Object.values(a.stageScores || {}).reduce((s, x) => s + (Number(x.score) || 0), 0);
            const sumB = Object.values(b.stageScores || {}).reduce((s, x) => s + (Number(x.score) || 0), 0);
            return sumB - sumA;
          });

          const trimmed = list.slice(0, 200);
          await env.SCORES_KV.put("sambung_je_leaderboard_v1", JSON.stringify(trimmed));
          return new Response(JSON.stringify({ ok: true, scores: trimmed }), { headers });
        } catch (err) {
          return new Response(JSON.stringify({ error: "Ralat pelayan SAMBUNG JE" }), { status: 500, headers });
        }
      }
    }

    // Semua laluan lain dilayan oleh Static Assets
    return env.ASSETS.fetch(request);
  }
};

function isAllowedOrigin(origin) {
  if (!origin) return true;
  return (
    origin === "https://mainkejab.my" ||
    origin === "https://www.mainkejab.my" ||
    origin.endsWith(".workers.dev") ||
    origin.startsWith("http://localhost")
  );
}

function deduplicateBestScores(entries) {
  const bestByThreads = new Map();

  for (const item of entries) {
    if (!item || typeof item !== "object") continue;
    const key = String(item.threads || item.name || "").trim().toLowerCase();
    if (!key) continue;

    const currentScore = Number(item.score) || 0;
    const existing = bestByThreads.get(key);

    if (!existing || currentScore > existing.score) {
      bestByThreads.set(key, {
        ...item,
        score: currentScore
      });
    }
  }

  return Array.from(bestByThreads.values()).sort(
    (a, b) => b.score - a.score || (a.createdAt || 0) - (b.createdAt || 0)
  );
}
