const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'index.html');
let c = fs.readFileSync(htmlPath, 'utf8');

const ANCHOR = '// 2. SLIDE 2: LANIL Action Figure — accurate template composite (pixel blueprint 415x652)';
const anchorIdx = c.indexOf(ANCHOR);
if (anchorIdx < 0) {
  console.error('Anchor not found');
  process.exit(1);
}

const blockStart = c.indexOf('if (figureFrame)', anchorIdx);
let depth = 0, inBlock = false, blockEnd = -1;
for (let i = blockStart; i < c.length; i++) {
  if (c[i] === '{') { depth++; inBlock = true; }
  if (c[i] === '}') { depth--; }
  if (inBlock && depth === 0) { blockEnd = i + 1; break; }
}
if (blockEnd < 0) {
  console.error('Could not find end of if(figureFrame)');
  process.exit(1);
}

const NEW_BLOCK = `if (figureFrame) {
    const figSportEmoji = (typeof getSportIcon === 'function' && a.primary_sport) ? getSportIcon(a.primary_sport) : '🏈';
    if (isRyder) {
      figureFrame.innerHTML = \`<img src="/assets/ryder_lyons_custom_figure.jpg" alt="Ryder Lyons 3D Action Figure" class="w-full h-full object-contain">\`;
    } else {
      const photoEl = photoSrc
        ? \`<img src="\${photoSrc}" alt="\${escapeHtml(a.full_name||'')}" class="w-full h-full object-cover" style="object-position:top center;">\`
        : \`<div class="w-full h-full">\${renderAthleteAvatar(a)}</div>\`;

      figureFrame.innerHTML = \`
        <div class="w-full h-full flex items-center justify-center bg-slate-950 p-1">
          <div class="relative h-full max-w-full aspect-[415/652] bg-white overflow-hidden rounded-lg shadow-xl" style="isolation:isolate;container-type:inline-size;">

            <!-- Layer 1: Player photo in blister window zone -->
            <div class="absolute z-0 overflow-hidden bg-slate-100" style="left:4.8%;top:4.6%;width:90.4%;height:72.1%;">
              \${photoEl}
            </div>

            <!-- Layer 2: Template overlay — multiply on bg-white preserves white frame & gray nameplate -->
            <img src="/assets/lanil_action_figure_template.png"
                 alt="LANIL Action Figure"
                 class="absolute inset-0 w-full h-full object-fill pointer-events-none z-10"
                 style="mix-blend-mode:multiply;"
                 onerror="this.style.display='none'">

            <!-- Layer 3: Sport icon (bottom-right of player zone) -->
            <div class="absolute z-20 select-none drop-shadow-lg"
                 style="right:7%;bottom:27.9%;font-size:clamp(18px,7.5cqw,28px);line-height:1;">
              \${figSportEmoji}
            </div>

            <!-- Layer 4: Player name in nameplate strip (centered, high-contrast) -->
            <div class="absolute z-20 left-[4%] right-[4%] flex items-center justify-center rounded-sm bg-white/90 shadow-sm px-1.5"
                 style="top:93.6%;height:3.6%;">
              <span class="w-full text-center font-black uppercase tracking-wider truncate leading-none text-slate-950"
                    style="font-size:clamp(8px,3.2cqw,11px);">
                \${escapeHtml(a.full_name||'')}
              </span>
            </div>

          </div>
        </div>
      \`;
    }
  }`;

c = c.substring(0, blockStart) + NEW_BLOCK + c.substring(blockEnd);

// Also fix thumbFigure bg-[#0a0d1a] -> bg-white so multiply doesn't darken the thumbnail
const thumbTarget = `<div class="w-full h-full relative bg-[#0a0d1a] overflow-hidden" style="isolation:isolate;">`;
const thumbReplacement = `<div class="w-full h-full relative bg-white overflow-hidden" style="isolation:isolate;">`;
if (c.includes(thumbTarget)) {
  c = c.replace(thumbTarget, thumbReplacement);
  console.log('Updated thumbFigure background to bg-white');
}

fs.writeFileSync(htmlPath, c, 'utf8');
console.log('Updated Action Figure nameplate, bg-white multiply base, and 415/652 aspect alignment.');
