const fs = require('fs');
const path = require('path');

// 1. Add /api/image-proxy to server.js (idempotent)
const serverPath = path.join(__dirname, '..', 'server.js');
let srv = fs.readFileSync(serverPath, 'utf8');

if (!srv.includes('/api/image-proxy')) {
  const target = '    if (req.method === "GET" && safePath === "/api/stripe-config") {';
  const proxyRoute = `    if (req.method === "GET" && safePath === "/api/image-proxy") {
      const reqUrl = new URL(req.url, "http://localhost");
      const rawTarget = reqUrl.searchParams.get("url") || "";
      let parsed;
      try { parsed = new URL(rawTarget); } catch (_) {
        return sendJson(res, 400, { error: "Invalid image URL" });
      }
      if (!["https:", "http:"].includes(parsed.protocol)) {
        return sendJson(res, 400, { error: "Unsupported protocol" });
      }
      const host = parsed.hostname.toLowerCase();
      if (host === "localhost" || host === "::1" || /^127\\./.test(host) || /^10\\./.test(host) || /^192\\.168\\./.test(host) || /^169\\.254\\./.test(host)) {
        return sendJson(res, 403, { error: "Forbidden host" });
      }
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 10000);
        const upstream = await fetch(parsed.toString(), {
          signal: ctrl.signal,
          headers: { "User-Agent": "LANILSPORTS-ImageProxy/1.0" }
        });
        clearTimeout(timer);
        if (!upstream.ok) {
          return sendJson(res, 502, { error: "Upstream image error" });
        }
        const ct = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!ct.startsWith("image/")) {
          return sendJson(res, 415, { error: "Not an image" });
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.length > 10 * 1024 * 1024) {
          return sendJson(res, 413, { error: "Image too large" });
        }
        res.writeHead(200, {
          "Content-Type": ct,
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=86400"
        });
        return res.end(buf);
      } catch (proxyErr) {
        return sendJson(res, 502, { error: "Failed to fetch image" });
      }
    }
`;
  if (!srv.includes(target)) {
    console.error('Could not find stripe-config route in server.js');
    process.exit(1);
  }
  srv = srv.replace(target, proxyRoute + target);
  fs.writeFileSync(serverPath, srv, 'utf8');
  console.log('Added /api/image-proxy to server.js');
} else {
  console.log('/api/image-proxy already exists in server.js');
}

// 2. Add Download Action Figure PNG button + function to index.html
const htmlPath = path.join(__dirname, '..', 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

if (!html.includes('id="btn-download-figure"')) {
  const panelAnchor = '<div id="merch-action-2" class="merch-action-panel hidden mt-4 space-y-2.5">';
  const pIdx = html.indexOf(panelAnchor);
  if (pIdx < 0) {
    console.error('Could not find merch-action-2 in index.html');
    process.exit(1);
  }
  const downloadBtnHtml = `${panelAnchor}
        <button id="btn-download-figure" onclick="downloadActionFigure()" class="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-400/40 font-bold text-xs shadow transition flex items-center justify-center gap-2">
          <i class="fa-solid fa-download text-sm"></i>
          <span id="btn-download-figure-label">Download Action Figure PNG (Free)</span>
        </button>`;
  html = html.replace(panelAnchor, downloadBtnHtml);
  console.log('Added Download Action Figure PNG button to #merch-action-2');
}

// Update label in updateMerchSlidesForAthlete
if (!html.includes('btn-download-figure-label')) {
  console.error('btn-download-figure-label missing after insert');
  process.exit(1);
}
if (!html.includes("getElementById('btn-download-figure-label')")) {
  const labelAnchor = "const btnOrderFigureLabel = document.getElementById('btn-order-figure-label');";
  const lIdx = html.indexOf(labelAnchor);
  if (lIdx >= 0) {
    const labelUpdate = `const btnDownloadFigureLabel = document.getElementById('btn-download-figure-label');
  if (btnDownloadFigureLabel) btnDownloadFigureLabel.textContent = \`Download \${a.full_name} Action Figure PNG (Free)\`;

  ${labelAnchor}`;
    html = html.replace(labelAnchor, labelUpdate);
    console.log('Wired btn-download-figure-label in updateMerchSlidesForAthlete');
  }
}

// Add downloadActionFigure() function right before downloadCard()
if (!html.includes('async function downloadActionFigure()')) {
  const fnAnchor = 'async function downloadCard(isUnwatermarked = false) {';
  const fIdx = html.indexOf(fnAnchor);
  if (fIdx < 0) {
    console.error('Could not find downloadCard anchor in index.html');
    process.exit(1);
  }

  const fnCode = `// Export LANIL Action Figure Composite as a 2x Retina PNG (830x1304)
async function downloadActionFigure() {
  const a = currentCardAthlete;
  if (!a) return;
  const btn = document.getElementById('btn-download-figure');
  const prevHtml = btn ? btn.innerHTML : '';
  const cleanName = (a.full_name || 'Athlete').replace(/[^a-zA-Z0-9]/g, '-');

  const setBtnState = (htmlStr) => { if (btn) btn.innerHTML = htmlStr; };
  const loadCorsImg = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed: ' + src));
    img.src = src;
  });

  const loadPhotoWithProxyFallback = async (src) => {
    if (!src) return null;
    const isLocal = src.startsWith('/') || src.startsWith('data:') || src.startsWith(window.location.origin);
    if (isLocal) {
      try { return await loadCorsImg(src); } catch (_) { return null; }
    }
    try {
      return await loadCorsImg(src);
    } catch (_) {
      try {
        return await loadCorsImg('/api/image-proxy?url=' + encodeURIComponent(src));
      } catch (_2) {
        return null;
      }
    }
  };

  try {
    setBtnState('<i class="fa-solid fa-spinner fa-spin"></i> <span>Rendering Action Figure PNG...</span>');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    const isRyder = a.full_name && a.full_name.includes('Ryder Lyons');
    if (isRyder) {
      const ryderImg = await loadCorsImg('/assets/ryder_lyons_custom_figure.jpg');
      const rc = document.createElement('canvas');
      rc.width = ryderImg.naturalWidth || 830;
      rc.height = ryderImg.naturalHeight || 1304;
      rc.getContext('2d').drawImage(ryderImg, 0, 0, rc.width, rc.height);
      const link = document.createElement('a');
      link.download = 'LANIL-ActionFigure-' + cleanName + '.png';
      link.href = rc.toDataURL('image/png');
      link.click();
    } else {
      const W = 830, H = 1304; // 2x retina of 415x652 template
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');

      // White backdrop required for multiply blend
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      // Player zone: left 4.8%, top 4.6%, width 90.4%, height 72.1%
      const px = Math.round(W * 0.048);
      const py = Math.round(H * 0.046);
      const pw = Math.round(W * 0.904);
      const ph = Math.round(H * 0.721);

      const hasPhoto = a.headshot_url && a.headshot_url.trim() !== '' && !a.headshot_url.includes('unsplash.com');
      const photoSrc = hasPhoto ? a.headshot_url : '';
      const photoImg = await loadPhotoWithProxyFallback(photoSrc);

      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, ph);
      ctx.clip();

      if (photoImg && photoImg.naturalWidth > 0) {
        // object-fit: cover; object-position: top center
        const scale = Math.max(pw / photoImg.naturalWidth, ph / photoImg.naturalHeight);
        const dw = photoImg.naturalWidth * scale;
        const dh = photoImg.naturalHeight * scale;
        const dx = px + (pw - dw) / 2;
        const dy = py; // top-aligned
        ctx.drawImage(photoImg, dx, dy, dw, dh);
      } else {
        // Fallback gradient + jersey/initials if no photo or CORS blocked
        const grad = ctx.createLinearGradient(px, py, px, py + ph);
        grad.addColorStop(0, '#1e293b');
        grad.addColorStop(1, '#0f172a');
        ctx.fillStyle = grad;
        ctx.fillRect(px, py, pw, ph);
        const initials = (a.full_name || 'LA').split(/\\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
        ctx.fillStyle = '#fbbf24';
        ctx.font = '900 130px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initials, px + pw / 2, py + ph * 0.48);
      }
      ctx.restore();

      // Layer 2: Template overlay with multiply blend
      const tplImg = await loadCorsImg('/assets/lanil_action_figure_template.png');
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(tplImg, 0, 0, W, H);
      ctx.restore();

      // Layer 3: Sport icon at right 7%, bottom 27.9%
      const sportEmoji = (typeof getSportIcon === 'function' && a.primary_sport) ? getSportIcon(a.primary_sport) : '🏈';
      ctx.save();
      ctx.font = '56px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.fillText(sportEmoji, W * 0.93, H * (1 - 0.279));
      ctx.restore();

      // Layer 4: Nameplate pill (left 4%, right 4%, top 93.6%, height 3.6%)
      const nx = Math.round(W * 0.04);
      const ny = Math.round(H * 0.936);
      const nw = Math.round(W * 0.92);
      const nh = Math.round(H * 0.036);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(nx, ny, nw, nh, 6);
      else ctx.rect(nx, ny, nw, nh);
      ctx.fill();

      const labelText = (a.full_name || 'ATHLETE').toUpperCase();
      let fontSize = 24;
      ctx.font = '900 ' + fontSize + 'px Inter, system-ui, sans-serif';
      while (fontSize > 14 && ctx.measureText(labelText).width > nw - 24) {
        fontSize -= 1;
        ctx.font = '900 ' + fontSize + 'px Inter, system-ui, sans-serif';
      }
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, W / 2, ny + nh / 2 + 1);
      ctx.restore();

      const link = document.createElement('a');
      link.download = 'LANIL-ActionFigure-' + cleanName + '.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    }

    setBtnState('<i class="fa-solid fa-check text-emerald-400"></i> <span>Action Figure PNG Downloaded!</span>');
    if (typeof showToast === 'function') showToast('Action Figure PNG downloaded!');
    setTimeout(() => { if (btn) btn.innerHTML = prevHtml; }, 3000);
  } catch (err) {
    console.error('Action Figure export failed:', err);
    if (typeof showToast === 'function') showToast('Could not export Action Figure PNG.');
    if (btn) btn.innerHTML = prevHtml;
  }
}

`;

  html = html.substring(0, fIdx) + fnCode + html.substring(fIdx);
  console.log('Added downloadActionFigure() to index.html');
}

fs.writeFileSync(htmlPath, html, 'utf8');
console.log('Done.');
