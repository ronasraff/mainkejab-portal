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

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function getKvNamespace(env) {
  // Mengesan binding KV sedia ada secara automatik tanpa memecahkan konfigurasi wrangler.jsonc
  if (!env) return null;
  if (env.SCORES_KV) return env.SCORES_KV;
  if (env.LEADERBOARD_KV) return env.LEADERBOARD_KV;
  if (env.MAINKEJAB_KV) return env.MAINKEJAB_KV;
  if (env.KV) return env.KV;
  for (const key of Object.keys(env)) {
    if (env[key] && typeof env[key].get === "function" && typeof env[key].put === "function") {
      return env[key];
    }
  }
  return null;
}

function normalizeThreads(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .replace(/\s+/g, "")
    .replace(/[^a-zA-Z0-9._]/g, "");
  return cleaned ? "@" + cleaned : "@pemain";
}

// ============================================================================
// PENGENDALI API TAP KILAT (/api/session & /api/scores)
// ============================================================================
async function handleTapKilatSession(request, kv) {
  let body = {};
  try {
    body = await request.json();
  } catch (_) {}

  const name = String(body.name || "").trim().slice(0, 24);
  const state = String(body.state || "Selangor").trim().slice(0, 32);
  const threads = normalizeThreads(body.threads).slice(0, 34);

  if (!name) {
    return jsonResponse({ error: "Nama pemain diperlukan" }, 400);
  }

  const token = `tk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  if (kv) {
    await kv.put(
      `session:${token}`,
      JSON.stringify({ name, state, threads, createdAt: Date.now() }),
      { expirationTtl: 600 }
    );
  }

  return jsonResponse({ token });
}

async function handleGetTapKilatScores(kv) {
  if (!kv) return jsonResponse({ scores: [] });
  try {
    const raw = await kv.get(TAP_KILAT_KV_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return jsonResponse({ scores: Array.isArray(list) ? list : [] });
  } catch (_) {
    return jsonResponse({ scores: [] });
  }
}

async function handlePostTapKilatScore(request, kv) {
  if (!kv) return jsonResponse({ ok: false, error: "KV tidak dikonfigurasi" }, 500);

  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: "Format JSON tidak sah" }, 400);
  }

  const score = Math.max(0, Math.min(5000, Math.round(Number(body.score) || 0)));
  if (score <= 0) return jsonResponse({ ok: true });

  let playerMeta = null;
  const token = String(body.token || "").trim();
  if (token) {
    const sessionRaw = await kv.get(`session:${token}`);
    if (sessionRaw) {
      playerMeta = JSON.parse(sessionRaw);
      await kv.delete(`session:${token}`);
    }
  }

  if (!playerMeta && body.name) {
    playerMeta = {
      name: String(body.name).trim().slice(0, 24),
      state: String(body.state || "Selangor").trim().slice(0, 32),
      threads: normalizeThreads(body.threads).slice(0, 34),
    };
  }

  if (!playerMeta || !playerMeta.name) {
    return jsonResponse({ error: "Sesi atau maklumat pemain tidak sah" }, 400);
  }

  const raw = await kv.get(TAP_KILAT_KV_KEY);
  const existing = raw ? JSON.parse(raw) : [];
  const map = new Map();

  for (const item of Array.isArray(existing) ? existing : []) {
    const key = String(item.threads || item.name || "").toLowerCase();
    if (!key) continue;
    if (!map.has(key) || (Number(item.score) || 0) > map.get(key).score) {
      map.set(key, item);
    }
  }

  const playerKey = String(playerMeta.threads || playerMeta.name).toLowerCase();
  const prev = map.get(playerKey);
  if (!prev || score > prev.score) {
    map.set(playerKey, {
      id: `tk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: playerMeta.name,
      state: playerMeta.state,
      threads: playerMeta.threads,
      score,
      updatedAt: Date.now(),
    });
  }

  const updatedList = Array.from(map.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 100);

  await kv.put(TAP_KILAT_KV_KEY, JSON.stringify(updatedList));
  return jsonResponse({ ok: true, scores: updatedList });
}

// ============================================================================
// PENGENDALI API SAMBUNG JE (/api/sambung-je/scores)
// ============================================================================
async function handleGetSambungJeScores(kv) {
  if (!kv) return jsonResponse({ scores: [] });
  try {
    const raw = await kv.get(SAMBUNG_JE_KV_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return jsonResponse({ scores: Array.isArray(list) ? list : [] });
  } catch (_) {
    return jsonResponse({ scores: [] });
  }
}

async function handlePostSambungJeScore(request, kv) {
  if (!kv) return jsonResponse({ ok: false, error: "KV tidak dikonfigurasi" }, 500);

  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: "Format JSON tidak sah" }, 400);
  }

  const name = String(body.name || "").trim().slice(0, 24);
  const state = String(body.state || "Selangor").trim().slice(0, 32);
  const threads = normalizeThreads(body.threads).slice(0, 34);
  const stageId = Number(body.stageId);
  const timeMs = Math.max(500, Math.min(300000, Math.round(Number(body.timeMs) || 0)));
  const remainingMs = Math.max(0, Math.min(300000, Math.round(Number(body.remainingMs) || 0)));
  const score = Math.max(100, Math.min(3000, Math.round(Number(body.score) || 0)));

  if (!name || ![1, 2, 3, 4, 5, 6].includes(stageId)) {
    return jsonResponse({ error: "Data tahap atau pemain tidak sah" }, 400);
  }

  const raw = await kv.get(SAMBUNG_JE_KV_KEY);
  const existing = raw ? JSON.parse(raw) : [];
  const list = Array.isArray(existing) ? existing : [];

  const playerKey = String(threads || name).toLowerCase();
  let record = list.find(
    (item) => String(item.threads || item.name || "").toLowerCase() === playerKey
  );

  if (!record) {
    record = {
      id: String(body.id || `sj-${Date.now()}`),
      name,
      state,
      threads,
      stageScores: {},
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

  // Susun mengikut jumlah markah tertinggi & simpan 100 pemain teratas
  list.sort((a, b) => {
    const sumA = Object.values(a.stageScores || {}).reduce((s, x) => s + (Number(x.score) || 0), 0);
    const sumB = Object.values(b.stageScores || {}).reduce((s, x) => s + (Number(x.score) || 0), 0);
    return sumB - sumA;
  });

  const trimmed = list.slice(0, 100);
  await kv.put(SAMBUNG_JE_KV_KEY, JSON.stringify(trimmed));

  return jsonResponse({ ok: true, scores: trimmed });
}

// ============================================================================
// ENTRYPOINT CLOUDFLARE WORKER
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS" && path.startsWith("/api/")) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const kv = getKvNamespace(env);

    // Laluan API TAP KILAT
    if (path === "/api/session" && request.method === "POST") {
      return handleTapKilatSession(request, kv);
    }
    if (path === "/api/scores") {
      if (request.method === "GET") return handleGetTapKilatScores(kv);
      if (request.method === "POST") return handlePostTapKilatScore(request, kv);
    }

    // Laluan API SAMBUNG JE (Berasingan)
    if (path === "/api/sambung-je/scores") {
      if (request.method === "GET") return handleGetSambungJeScores(kv);
      if (request.method === "POST") return handlePostSambungJeScore(request, kv);
    }

    // Hidangkan fail statik (index.html, tap-kilat.html, sambung-je.html)
    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
