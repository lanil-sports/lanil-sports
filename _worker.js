// Cloudflare Worker for LANILSPORTS.COM
// - Serves static assets from the attached assets directory (public/).
// - Proxies /api/* requests to the LANIL backend (server.js) via BACKEND_URL.
// - Enforces deny rules for sensitive paths/extensions (defense in depth).
// - Provides /api/vote edge endpoint with basic rate limiting + optional Turnstile.

const DEFAULT_BACKEND = "http://127.0.0.1:3000";

const BLOCKED_EXTENSIONS = /\.(sql|md|toml|xlsx|docx|pptx|bak|log|env|map)$/i;
const BLOCKED_PATHS = [
  /^\/scripts(\/|$)/i,
  /^\/data(\/|$)/i,
  /^\/supabase(\/|$)/i,
  /^\/docs(\/|$)/i,
  /^\/tools(\/|$)/i,
  /^\/logs(\/|$)/i,
  /^\/node_modules(\/|$)/i,
  /^\/\.git(\/|$)/i,
  /^\/\.github(\/|$)/i,
  /^\/server\.js$/i,
  /^\/package\.json$/i,
  /^\/package-lock\.json$/i,
  /^\/wrangler\.toml$/i,
  /^\/_worker\.js$/i,
  /^\/_headers$/i,
  /^\/\.env/i,
];

function isBlockedPath(pathname) {
  if (BLOCKED_EXTENSIONS.test(pathname)) return true;
  return BLOCKED_PATHS.some((re) => re.test(pathname));
}

function json(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function getClientIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Best-effort per-isolate rate limit (defense in depth; use Cloudflare Rate Limiting/KV for stronger guarantees).
const RATE_BUCKET = new Map();
function isRateLimited(key, limit, windowMs) {
  const now = Date.now();
  const entry = RATE_BUCKET.get(key);
  if (!entry || entry.resetAt <= now) {
    RATE_BUCKET.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  if (entry.count > limit) return true;
  return false;
}

async function verifyTurnstile(env, token, ip) {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: true, skipped: true }; // allow when not configured
  if (!token) return { ok: false, error: "missing_turnstile_token" };
  const body = new URLSearchParams();
  body.set("secret", secret);
  body.set("response", token);
  if (ip && ip !== "unknown") body.set("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: !!data.success, data };
}

async function handleVote(request, env) {
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });

  const ip = getClientIp(request);
  const ua = request.headers.get("user-agent") || "";
  const rlKey = `vote:${ip}`;
  if (isRateLimited(rlKey, 10, 10 * 60 * 1000)) {
    return json(429, { error: "rate_limited", message: "Too many votes. Please try again later." });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const pollId = String(body?.poll_id || "player_of_week").slice(0, 64);
  const athleteId = String(body?.athlete_id || "").trim();
  const turnstileToken = String(body?.turnstile_token || "");
  if (!athleteId || !/^[0-9a-f-]{20,64}$/i.test(athleteId)) {
    return json(400, { error: "invalid_athlete_id" });
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(pollId)) {
    return json(400, { error: "invalid_poll_id" });
  }

  const turnstile = await verifyTurnstile(env, turnstileToken, ip);
  if (!turnstile.ok) {
    return json(403, { error: "turnstile_failed" });
  }

  const supabaseUrl = env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return json(501, { error: "vote_not_configured" });
  }

  // Server-side fingerprint: binds vote to IP+UA+day (limits ballot stuffing without storing raw IP).
  const day = new Date().toISOString().slice(0, 10);
  const voterFingerprint = await sha256Hex(`${ip}|${ua}|${pollId}|${day}|${env.VOTE_SALT || "lanil-vote-v1"}`);

  // Enforce one vote per poll/athlete/fingerprint/day via a uniqueness check.
  const checkUrl = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/fan_votes?select=id&poll_id=eq.${encodeURIComponent(pollId)}&athlete_id=eq.${encodeURIComponent(athleteId)}&voter_fingerprint=eq.${encodeURIComponent(voterFingerprint)}&limit=1`;
  const checkRes = await fetch(checkUrl, {
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
    },
  });
  if (!checkRes.ok) {
    return json(502, { error: "vote_check_failed" });
  }
  const existing = await checkRes.json().catch(() => []);
  if (Array.isArray(existing) && existing.length > 0) {
    return json(409, { error: "already_voted", message: "A vote has already been recorded for this device today." });
  }

  const insertRes = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/fan_votes`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({
      poll_id: pollId,
      athlete_id: athleteId,
      voter_fingerprint: voterFingerprint,
    }),
  });

  if (!insertRes.ok) {
    const text = await insertRes.text().catch(() => "");
    return json(502, { error: "vote_insert_failed", detail: text.slice(0, 200) });
  }

  return json(200, { ok: true });
}

async function proxyApi(request, env) {
  const url = new URL(request.url);
  const backendOrigin = (env.BACKEND_URL || DEFAULT_BACKEND).replace(/\/+$/, "");
  const target = backendOrigin + url.pathname + url.search;

  const headers = new Headers();
  const ct = request.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const hasBody = !["GET", "HEAD"].includes(request.method);
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const upstream = new Request(target, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });

  const upstreamRes = await fetch(upstream);
  const payload = await upstreamRes.arrayBuffer();
  const outHeaders = new Headers({
    "content-type": upstreamRes.headers.get("content-type") || "application/json",
    "cache-control": "no-store",
  });
  return new Response(payload, { status: upstreamRes.status, headers: outHeaders });
}

function isBlockedImageHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return (
    !host ||
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^0\./.test(host) ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^(fc|fd|fe80:)/i.test(host)
  );
}

async function handleImageProxy(request) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return json(405, { error: "method_not_allowed" });
  }
  const reqUrl = new URL(request.url);
  const rawTarget = reqUrl.searchParams.get("url") || "";
  let parsed;
  try {
    parsed = new URL(rawTarget);
  } catch {
    return json(400, { error: "Invalid image URL" });
  }
  if (!["https:", "http:"].includes(parsed.protocol)) {
    return json(400, { error: "Unsupported protocol" });
  }
  if (isBlockedImageHost(parsed.hostname)) {
    return json(403, { error: "Forbidden host" });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5",
      },
    });
    if (!upstream.ok) {
      return json(502, { error: "Upstream image error", status: upstream.status });
    }
    const ct = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!ct.startsWith("image/")) {
      return json(415, { error: "Not an image" });
    }
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > 10 * 1024 * 1024) {
      return json(413, { error: "Image too large" });
    }
    return new Response(request.method === "HEAD" ? null : buf, {
      status: 200,
      headers: {
        "Content-Type": ct,
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return json(502, { error: "Failed to fetch image" });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Block sensitive paths/extensions before anything else.
    if (isBlockedPath(url.pathname)) {
      return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    }

    // Edge-handled vote endpoint (preferred).
    if (url.pathname === "/api/vote") {
      return handleVote(request, env);
    }

    // Edge-handled CORS image proxy for Collectible Card & Merch PNG exports.
    if (url.pathname === "/api/image-proxy") {
      return handleImageProxy(request);
    }

    if (url.pathname.startsWith("/api/")) {
      return proxyApi(request, env);
    }

    const assetRes = await env.ASSETS.fetch(request);
    // Add security headers as defense-in-depth (also configured in public/_headers).
    const headers = new Headers(assetRes.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    headers.set("X-Frame-Options", "SAMEORIGIN");
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    headers.set("X-Permitted-Cross-Domain-Policies", "none");
    // CSP: kept compatible with current inline-script/static architecture.
    // TODO: remove 'unsafe-inline' by externalizing scripts and using nonces/hashes.
    if (!headers.get("Content-Security-Policy")) {
      headers.set("Content-Security-Policy", "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; media-src 'self' data: blob: https:; form-action 'self'; worker-src 'self' blob:; upgrade-insecure-requests");
    }
    return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers });
  },
};
