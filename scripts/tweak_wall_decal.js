const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

// 1. Update Slide 1 (Wall Decal) composite in updateMerchSlidesForAthlete
const DECAL_ANCHOR = '// 1. SLIDE 1: Wall Decal Frame';
const dIdx = html.indexOf(DECAL_ANCHOR);
if (dIdx < 0) {
  console.error('Could not find Slide 1 Wall Decal anchor');
  process.exit(1);
}
const dBlockStart = html.indexOf('if (decalFrame)', dIdx);
let depth = 0, inBlock = false, dBlockEnd = -1;
for (let i = dBlockStart; i < html.length; i++) {
  if (html[i] === '{') { depth++; inBlock = true; }
  if (html[i] === '}') { depth--; }
  if (inBlock && depth === 0) { dBlockEnd = i + 1; break; }
}
if (dBlockEnd < 0) {
  console.error('Could not find end of if(decalFrame)');
  process.exit(1);
}

const NEW_DECAL_BLOCK = `if (decalFrame) {
    const decalSportEmoji = (typeof getSportIcon === 'function' && a.primary_sport) ? getSportIcon(a.primary_sport) : '🏈';
    if (isRyder) {
      decalFrame.innerHTML = \`<img src="/assets/ryder_lyons_wall_decal.jpg" alt="Ryder Lyons Wall Decal" class="w-full h-full object-contain">\`;
    } else {
      const decalPhotoEl = photoSrc
        ? \`<img src="\${photoSrc}" alt="\${escapeHtml(a.full_name||'')}" class="w-full h-full object-cover" style="object-position:top center;">\`
        : \`<div class="w-full h-full">\${renderAthleteAvatar(a)}</div>\`;

      decalFrame.innerHTML = \`
        <div class="w-full h-full flex items-center justify-center bg-slate-950 p-1">
          <div class="relative w-full max-h-full aspect-square bg-slate-900 overflow-hidden rounded-xl shadow-xl" style="container-type:inline-size;">
            <img src="/assets/lanil_wall_decal.jpg" alt="Wall Decal Template" class="absolute inset-0 w-full h-full object-cover pointer-events-none">

            <!-- Fathead-style die-cut vinyl sticker frame -->
            <div class="absolute left-1/2 top-[47%] -translate-x-1/2 -translate-y-1/2 w-[56%] h-[68%] rounded-2xl overflow-hidden bg-slate-900 ring-[3px] ring-white/95 shadow-[0_14px_30px_rgba(0,0,0,0.75)]">
              \${decalPhotoEl}
            </div>

            <!-- Bonus sport decal badge -->
            <div class="absolute z-10 select-none drop-shadow-lg" style="right:15%;top:11%;font-size:clamp(16px,7cqw,26px);line-height:1;">
              \${decalSportEmoji}
            </div>

            <!-- Vinyl nameplate strip -->
            <div class="absolute bottom-[5.5%] left-1/2 -translate-x-1/2 max-w-[86%] px-3 py-1 rounded-md bg-slate-950/90 border border-emerald-400/70 text-emerald-200 font-extrabold uppercase tracking-wider truncate shadow-lg" style="font-size:clamp(8px,3.1cqw,11px);">
              \${escapeHtml(a.full_name||'')} &bull; \${escapeHtml(posTitle||'')}
            </div>
          </div>
        </div>
      \`;
    }
  }`;

html = html.substring(0, dBlockStart) + NEW_DECAL_BLOCK + html.substring(dBlockEnd);
console.log('Updated decalFrame composite');

// 2. Add Download Wall Decal Preview button in #merch-action-1
if (!html.includes('id="btn-download-decal"')) {
  const panelAnchor = '<div id="merch-action-1" class="merch-action-panel hidden mt-4 space-y-2.5">';
  if (!html.includes(panelAnchor)) {
    console.error('Could not find merch-action-1');
    process.exit(1);
  }
  const btnHtml = `${panelAnchor}
        <button id="btn-download-decal" onclick="downloadWallDecal()" class="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-400/40 font-bold text-xs shadow transition flex items-center justify-center gap-2">
          <i class="fa-solid fa-download text-sm"></i>
          <span id="btn-download-decal-label">Download Wall Decal Preview PNG (Free)</span>
        </button>`;
  html = html.replace(panelAnchor, btnHtml);
  console.log('Added Download Wall Decal Preview button to #merch-action-1');
}

// 3. Wire btn-download-decal-label in updateMerchSlidesForAthlete
if (!html.includes("getElementById('btn-download-decal-label')")) {
  const labelAnchor = "const btnOrderDecalLabel = document.getElementById('btn-order-decal-label');";
  if (html.includes(labelAnchor)) {
    const labelUpdate = `const btnDownloadDecalLabel = document.getElementById('btn-download-decal-label');
  if (btnDownloadDecalLabel) btnDownloadDecalLabel.textContent = \`Download \${a.full_name} Wall Decal Preview (Free)\`;

  ${labelAnchor}`;
    html = html.replace(labelAnchor, labelUpdate);
    console.log('Wired btn-download-decal-label');
  }
}

// 4. Add downloadWallDecal() right before downloadActionFigure()
if (!html.includes('async function downloadWallDecal()')) {
  const fnAnchor = 'async function downloadActionFigure() {';
  const fIdx = html.indexOf(fnAnchor);
  if (fIdx < 0) {
    console.error('Could not find downloadActionFigure anchor');
    process.exit(1);
  }

  const decalFn = `// Export LANIL Peel & Stick Wall Decal Preview as 1024x1024 PNG
async function downloadWallDecal() {
  const a = currentCardAthlete;
  if (!a) return;
  const btn = document.getElementById('btn-download-decal');
  const prevHtml = btn ? btn.innerHTML : '';
  const cleanName = (a.full_name || 'Athlete').replace(/[^a-zA-Z0-9]/g, '-');
  const setBtnState = (s) => { if (btn) btn.innerHTML = s; };

  const loadCorsImg = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });

  const loadWithProxy = async (src) => {
    if (!src) return null;
    const isLocal = src.startsWith('/') || src.startsWith('data:') || src.startsWith(window.location.origin);
    if (isLocal) {
      try { return await loadCorsImg(src); } catch (_) { return null; }
    }
    try { return await loadCorsImg(src); }
    catch (_) {
      try { return await loadCorsImg('/api/image-proxy?url=' + encodeURIComponent(src)); }
      catch (_2) { return null; }
    }
  };

  try {
    setBtnState('<i class="fa-solid fa-spinner fa-spin"></i> <span>Rendering Wall Decal PNG...</span>');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    const isRyder = a.full_name && a.full_name.includes('Ryder Lyons');
    const S = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d');

    if (isRyder) {
      const rImg = await loadCorsImg('/assets/ryder_lyons_wall_decal.jpg');
      ctx.drawImage(rImg, 0, 0, S, S);
    } else {
      const bgImg = await loadCorsImg('/assets/lanil_wall_decal.jpg');
      ctx.drawImage(bgImg, 0, 0, S, S);

      // Die-cut photo frame: centered at x=50%, y=47%, w=56%, h=68%
      const fw = Math.round(S * 0.56);
      const fh = Math.round(S * 0.68);
      const fx = Math.round((S - fw) / 2);
      const fy = Math.round(S * 0.47 - fh / 2);

      const hasPhoto = a.headshot_url && a.headshot_url.trim() !== '' && !a.headshot_url.includes('unsplash.com');
      const photoImg = await loadWithProxy(hasPhoto ? a.headshot_url : '');

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 14;
      ctx.fillStyle = '#0f172a';
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(fx, fy, fw, fh, 28); ctx.fill(); }
      else { ctx.fillRect(fx, fy, fw, fh); }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, 28);
      else ctx.rect(fx, fy, fw, fh);
      ctx.clip();

      if (photoImg && photoImg.naturalWidth > 0) {
        const scale = Math.max(fw / photoImg.naturalWidth, fh / photoImg.naturalHeight);
        const dw = photoImg.naturalWidth * scale;
        const dh = photoImg.naturalHeight * scale;
        ctx.drawImage(photoImg, fx + (fw - dw) / 2, fy, dw, dh);
      } else {
        const grad = ctx.createLinearGradient(fx, fy, fx, fy + fh);
        grad.addColorStop(0, '#1e293b');
        grad.addColorStop(1, '#0f172a');
        ctx.fillStyle = grad;
        ctx.fillRect(fx, fy, fw, fh);
        const initials = (a.full_name || 'LA').split(/\\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
        ctx.fillStyle = '#34d399';
        ctx.font = '900 160px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initials, fx + fw / 2, fy + fh * 0.48);
      }
      ctx.restore();

      // White die-cut vinyl border
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, 28);
      else ctx.rect(fx, fy, fw, fh);
      ctx.stroke();
      ctx.restore();

      // Sport icon badge
      const sportEmoji = (typeof getSportIcon === 'function' && a.primary_sport) ? getSportIcon(a.primary_sport) : '🏈';
      ctx.save();
      ctx.font = '68px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 14;
      ctx.fillText(sportEmoji, S * 0.85, S * 0.11);
      ctx.restore();

      // Nameplate pill at bottom
      const posTitle = (typeof getFullPositionTitle === 'function') ? getFullPositionTitle(a.position, a.primary_sport) : (a.position || 'Athlete');
      const labelText = ((a.full_name || 'ATHLETE') + ' • ' + posTitle).toUpperCase();
      let fontSize = 26;
      ctx.font = '800 ' + fontSize + 'px Inter, system-ui, sans-serif';
      while (fontSize > 16 && ctx.measureText(labelText).width > S * 0.80) {
        fontSize -= 1;
        ctx.font = '800 ' + fontSize + 'px Inter, system-ui, sans-serif';
      }
      const pillW = Math.min(S * 0.86, ctx.measureText(labelText).width + 48);
      const pillH = 52;
      const pillX = (S - pillW) / 2;
      const pillY = S * 0.945 - pillH;
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(pillX, pillY, pillW, pillH, 12);
      else ctx.rect(pillX, pillY, pillW, pillH);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a7f3d0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, S / 2, pillY + pillH / 2 + 1);
      ctx.restore();
    }

    const link = document.createElement('a');
    link.download = 'LANIL-WallDecal-' + cleanName + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();

    setBtnState('<i class="fa-solid fa-check text-emerald-400"></i> <span>Wall Decal PNG Downloaded!</span>');
    if (typeof showToast === 'function') showToast('Wall Decal PNG downloaded!');
    setTimeout(() => { if (btn) btn.innerHTML = prevHtml; }, 3000);
  } catch (err) {
    console.error('Wall Decal export failed:', err);
    if (typeof showToast === 'function') showToast('Could not export Wall Decal PNG.');
    if (btn) btn.innerHTML = prevHtml;
  }
}

`;

  html = html.substring(0, fIdx) + decalFn + html.substring(fIdx);
  console.log('Added downloadWallDecal()');
}

fs.writeFileSync(htmlPath, html, 'utf8');
console.log('Done.');
