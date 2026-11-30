/**
 * Patch: Update Action Figure composite - accurate template placement
 * Template 415x652 pixel analysis:
 *   Player photo zone: left=4.8%, top=4.6%, width=90.4%, height=72.1%
 *   Template overlay:  mix-blend-mode:multiply (blister window reveals photo)
 *   Sport icon:        right=7%, bottom=28%
 *   Nameplate:         top=95.1%, height=1.5%
 */
const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'index.html');
let c = fs.readFileSync(htmlPath, 'utf8');

// STEP 1: Copy template PNG to /assets/ for serving
const templateSrc = path.join(__dirname, '..', 'LANIL Action Figure', 'LANIL Action Figure Template.png');
const templateDst = path.join(__dirname, '..', 'assets', 'lanil_action_figure_template.png');
if (fs.existsSync(templateSrc)) {
  fs.copyFileSync(templateSrc, templateDst);
  console.log('Copied template PNG to assets/');
}

// STEP 2: Find and replace the figure frame block using anchor + brace matching
const ANCHOR = '// 2. SLIDE 2: Custom 3D Athlete Figure & Bobblehead';
const anchorIdx = c.indexOf(ANCHOR);
if (anchorIdx < 0) {
  console.error('Could not find SLIDE 2 anchor comment');
  process.exit(1);
}

// Find the 'if (figureFrame)' block start after the anchor
const blockStart = c.indexOf('if (figureFrame)', anchorIdx);
if (blockStart < 0) { console.error('No if(figureFrame) after anchor'); process.exit(1); }

// Find matching closing brace
let depth = 0, inBlock = false, blockEnd = -1;
for (let i = blockStart; i < c.length; i++) {
  if (c[i] === '{') { depth++; inBlock = true; }
  if (c[i] === '}') { depth--; }
  if (inBlock && depth === 0) { blockEnd = i + 1; break; }
}
if (blockEnd < 0) { console.error('Could not find end of if(figureFrame) block'); process.exit(1); }

console.log('Found if(figureFrame) block:', blockStart, '->', blockEnd);

const NEW_BLOCK = `if (figureFrame) {
    const figSportEmoji = (typeof sportEmojis !== 'undefined' && a.primary_sport) ? (sportEmojis[a.primary_sport] || '\u{1F3C8}') : '\u{1F3C8}';
    if (isRyder) {
      figureFrame.innerHTML = \`<img src="/assets/ryder_lyons_custom_figure.jpg" alt="Ryder Lyons 3D Action Figure" class="w-full h-full object-contain">\`;
    } else {
      /* Accurate composite per pixel blueprint:
         Layer 1 (z-0):  player photo at left=4.8% top=4.6% w=90.4% h=72.1%
         Layer 2 (z-10): template PNG with mix-blend-mode:multiply
                         (near-white blister window y=200-500px reveals photo beneath;
                          dark zones y=30-199 & y=500-619 act as opaque blister backing)
         Layer 3 (z-20): sport icon at right=7% bottom=28% of frame
         Layer 4 (z-20): player name at nameplate zone top=95.1% h=1.5%        */
      const photoEl = photoSrc
        ? \`<img src="\${photoSrc}" alt="\${escapeHtml(a.full_name||'')}" class="w-full h-full object-cover" style="object-position:top center;">\`
        : \`<div class="w-full h-full">\${renderAthleteAvatar(a)}</div>\`;

      figureFrame.innerHTML = \`
        <div class="w-full h-full relative bg-[#0a0d1a] overflow-hidden rounded-xl" style="isolation:isolate;">

          <!-- Layer 1: Player photo in blister window zone -->
          <div class="absolute z-0 overflow-hidden" style="left:4.8%;top:4.6%;width:90.4%;height:72.1%;">
            \${photoEl}
          </div>

          <!-- Layer 2: Template overlay — multiply blend reveals player through white blister zone -->
          <img src="/assets/lanil_action_figure_template.png"
               alt="LANIL Action Figure"
               class="absolute inset-0 w-full h-full object-contain pointer-events-none z-10"
               style="mix-blend-mode:multiply;"
               onerror="this.style.display='none'">

          <!-- Layer 3: Sport icon (bottom-right of player zone) -->
          <div class="absolute z-20 select-none drop-shadow-lg"
               style="right:7%;bottom:27.9%;font-size:clamp(18px,5%,28px);line-height:1;">
            \${figSportEmoji}
          </div>

          <!-- Layer 4: Player name in nameplate strip (y=620-629 = 95.1-96.5% of 652px height) -->
          <div class="absolute z-20 w-full text-center font-black uppercase tracking-widest truncate"
               style="top:95.1%;height:1.5%;font-size:clamp(5px,1.8vw,10px);color:#1e293b;padding:0 4%;">
            \${escapeHtml(a.full_name||'')}
          </div>

        </div>
      \`;
    }
  }`;

c = c.substring(0, anchorIdx) + '// 2. SLIDE 2: LANIL Action Figure — accurate template composite (pixel blueprint 415x652)\n  ' + NEW_BLOCK + '\n\n  ' + c.substring(blockEnd).trimStart();

// STEP 3: Also update thumbFigure block
const THUMB_ANCHOR = 'thumbFigure.innerHTML = isRyder';
const thumbIdx = c.indexOf(THUMB_ANCHOR);
if (thumbIdx >= 0) {
  // Find the if(thumbFigure) block containing this
  const thumbBlockStart = c.lastIndexOf('if (thumbFigure)', thumbIdx);
  let td = 0, tinBlock = false, thumbBlockEnd = -1;
  for (let i = thumbBlockStart; i < c.length; i++) {
    if (c[i] === '{') { td++; tinBlock = true; }
    if (c[i] === '}') { td--; }
    if (tinBlock && td === 0) { thumbBlockEnd = i + 1; break; }
  }
  if (thumbBlockEnd > 0) {
    const NEW_THUMB = `if (thumbFigure) {
    thumbFigure.innerHTML = isRyder
      ? \`<img src="/assets/ryder_lyons_custom_figure.jpg" alt="Ryder Lyons Action Figure" class="w-full h-full object-cover">\`
      : \`<div class="w-full h-full relative bg-[#0a0d1a] overflow-hidden" style="isolation:isolate;">
          <div class="absolute z-0 overflow-hidden" style="left:4.8%;top:4.6%;width:90.4%;height:72.1%;">\${thumbHero}</div>
          <img src="/assets/lanil_action_figure_template.png" class="absolute inset-0 w-full h-full object-contain pointer-events-none z-10" style="mix-blend-mode:multiply;" onerror="this.style.display='none'">
        </div>\`;
  }`;
    c = c.substring(0, thumbBlockStart) + NEW_THUMB + c.substring(thumbBlockEnd);
    console.log('Updated thumbFigure block');
  }
}

fs.writeFileSync(htmlPath, c, 'utf8');
console.log('Done. File size:', c.length);
console.log('');
console.log('=== ACTION FIGURE BLUEPRINT APPLIED ===');
console.log('Player zone: left=4.8% top=4.6% width=90.4% height=72.1%');
console.log('Template:    mix-blend-mode:multiply over player photo');
console.log('Sport icon:  right=7% bottom=27.9%');
console.log('Nameplate:   top=95.1% height=1.5% centered');
