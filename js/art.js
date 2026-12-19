/**
 * Nur Damlası — Dual-Layer Free Artwork Engine
 *
 * Layer 1 (0ms Instant, 100% Free & Offline):
 *   Content-aware procedural watercolor/gouache atmospheric canvas painting
 *   with volumetric light, subtle paper grain, and delicate antique-gold
 *   Seljuk/tezhip corner geometry.
 *
 * Layer 2 (~3-6s Free AI Artwork, CORS-verified):
 *   Public Black Forest Labs FLUX.1-schnell Hugging Face Space via Gradio SSE API.
 *   Blobs cached in IndexedDB (LRU max 40 images) so repeat views load instantaneously.
 *   Gracefully stays on Layer 1 whenever offline, slow, or rate-limited.
 */

const FLUX_API_URL = 'https://black-forest-labs-flux-1-schnell.hf.space/gradio_api/call/infer';
const IDB_NAME = 'nur-damlasi-art-v1';
const IDB_STORE = 'images';
const MAX_CACHED_IMAGES = 40;

const MOTIF_CONFIG = {
  nur: {
    label: 'Nur & Şafak',
    palettes: [
      ['#183D34', '#2F6A56', '#D4A857', '#F8E7B9'],
      ['#27384C', '#566A78', '#DDA853', '#FBF0D1'],
    ],
    keywords: ['nur', 'güneş', 'gunes', 'ışık', 'isik', 'ziya', 'şafak', 'safak', 'sabah', 'şua', 'sua', 'parlak', 'aydın', 'lema'],
    prompt: 'warm golden dawn light rays breaking softly through misty Anatolian mountains and cypress trees, serene luminous atmosphere, Ottoman watercolor and gouache painting'
  },
  cosmos: {
    label: 'Sema & Yıldızlar',
    palettes: [
      ['#0E1E2E', '#1F3F58', '#C9A258', '#F2E5C6'],
      ['#171C33', '#2E3A59', '#D6B067', '#F3ECD8'],
    ],
    keywords: ['semavat', 'sema', 'gök', 'yıldız', 'yildiz', 'kâinat', 'kainat', 'feza', 'gezegen', 'küre', 'ay', 'kamer', 'gece', 'sonsuz', 'ebed'],
    prompt: 'tranquil starry night sky above distant crescent moon and rolling hills, subtle golden dust nebula, peaceful contemplative Islamic aesthetic, fine gouache watercolor illustration'
  },
  sea: {
    label: 'Bahr & Rahmet',
    palettes: [
      ['#12313F', '#255F6E', '#C99F52', '#EFE8D5'],
      ['#163C45', '#34727A', '#D6B36D', '#F5EFE0'],
    ],
    keywords: ['deniz', 'bahr', 'nehir', 'ırmak', 'su', 'damla', 'katre', 'rahmet', 'yağmur', 'yagmur', 'bulut', 'dalga', 'gemi', 'ummân', 'okyanus'],
    prompt: 'calm turquoise sea meeting golden horizon at dusk, gentle shimmering light reflections on water, misty distant shore, serene Ottoman painterly watercolor art'
  },
  garden: {
    label: 'Gülşen & Bahar',
    palettes: [
      ['#1D3E2E', '#3A6B4C', '#D1A054', '#F6ECD4'],
      ['#26402B', '#4D6D47', '#C98967', '#F5EAE0'],
    ],
    keywords: ['bahar', 'çiçek', 'cicek', 'gül', 'gul', 'ağaç', 'agac', 'bahçe', 'bahce', 'yaprak', 'çekirdek', 'cekirdek', 'meyve', 'tohum', 'haşir', 'cennet', 'kuş', 'bülbül'],
    prompt: 'serene Ottoman walled courtyard garden in spring, blooming soft roses, olive branches, marble fountain glistening in gentle sunlight, traditional watercolor gouache painting'
  },
  lantern: {
    label: 'Fener & Tefekkür',
    palettes: [
      ['#1E2623', '#36463D', '#D9A64D', '#F9E5B8'],
      ['#2E221B', '#543C2D', '#DFA750', '#FBE6BC'],
    ],
    keywords: ['kalb', 'kalp', 'ruh', 'vicdan', 'dua', 'münacat', 'namaz', 'ibadet', 'zikir', 'şükür', 'hüzün', 'teselli', 'sabır', 'fener', 'kandil', 'lamba', 'mum', 'hastalık', 'şifa'],
    prompt: 'ornate brass Ottoman lantern softly glowing with warm golden candlelight beside an open antique wooden bookstand in a quiet stone archway, peaceful chiaroscuro, watercolor painting'
  },
  journey: {
    label: 'Sahra & Sefer',
    palettes: [
      ['#3A2C22', '#7C5A3B', '#DBA555', '#F7E7C8'],
      ['#322E38', '#6B594B', '#D4A056', '#F5E4C3'],
    ],
    keywords: ['sahra', 'çöl', 'yol', 'yolcu', 'sefer', 'seyahat', 'seyyah', 'dünya', 'misafir', 'kervan', 'menzil', 'dağ', 'barla', 'kastamonu', 'emirdağ'],
    prompt: 'serene golden sunset over rolling Anatolian hills and a winding quiet footpath with solitary cypress trees, warm atmospheric haze, poetic watercolor landscape painting'
  },
  dome: {
    label: 'Kubbe & Nur',
    palettes: [
      ['#183635', '#2E5C56', '#D4A857', '#F6EBD4'],
      ['#242B3B', '#45516B', '#D6AA5B', '#F7EEDA'],
    ],
    keywords: ['cami', 'mescid', 'kubbe', 'mihrab', 'iman', 'tevhid', 'kur\'an', 'kuran', 'peygamber', 'resul', 'sultan', 'saray', 'mülk', 'bina', 'sanat'],
    prompt: 'sunbeams streaming diagonally through geometric stained-glass windows inside a serene classical Ottoman stone dome interior, floating dust motes, warm ivory and emerald palette, painterly watercolor'
  },
  manuscript: {
    label: 'Kalem & Kitap',
    palettes: [
      ['#1F3830', '#385C4E', '#CFA24E', '#F7F0E0'],
      ['#2B2F3A', '#4D5566', '#D4A857', '#F7EFE0'],
    ],
    keywords: ['kitab', 'kitap', 'kalem', 'harf', 'satır', 'mektup', 'söz', 'hikmet', 'ilim', 'marifet', 'risale', 'eser', 'yazı'],
    prompt: 'antique leather-bound manuscripts with delicate gold geometric border resting on a carved wooden desk beside a reed pen and warm window light, tranquil scholarly mood, watercolor gouache art'
  }
};

// Deterministic PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function analyzePassageMood(text, bookId = 'sozler', seedOffset = 0) {
  const lower = (text || '').toLocaleLowerCase('tr-TR');
  let bestKey = 'nur';
  let bestScore = -1;

  for (const [key, cfg] of Object.entries(MOTIF_CONFIG)) {
    let score = 0;
    for (const kw of cfg.keywords) {
      if (lower.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestKey = key;
    }
  }

  // Tie-break deterministically using bookId + text hash
  if (bestScore === 0) {
    const keys = Object.keys(MOTIF_CONFIG);
    bestKey = keys[(hashString(`${bookId}:${lower.slice(0, 60)}`) + seedOffset) % keys.length];
  }

  const cfg = MOTIF_CONFIG[bestKey];
  const paletteIdx = (hashString(lower.slice(0, 80)) + seedOffset) % cfg.palettes.length;
  const palette = cfg.palettes[paletteIdx];
  const baseSeed = hashString(`${bookId}:${lower.slice(0, 120)}:${seedOffset}`) % 2147483640;

  const fullPrompt = `${cfg.prompt}, no text, no letters, no watermark, no people, no faces, no signatures, soft museum-quality fine art painting, rich harmonious composition`;

  return {
    motif: bestKey,
    label: cfg.label,
    palette,
    seed: baseSeed,
    prompt: fullPrompt
  };
}

/**
 * Draw delicate antique-gold Seljuk/tezhip corner accents and thin frame line.
 */
function drawTezhipFrame(ctx, w, h, goldColor) {
  const pad = Math.round(Math.min(w, h) * 0.042);
  ctx.save();
  ctx.strokeStyle = goldColor;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = Math.max(1.2, w * 0.002);
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Inner faint hair-line
  const pad2 = pad + Math.round(Math.min(w, h) * 0.014);
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = Math.max(0.8, w * 0.0012);
  ctx.strokeRect(pad2, pad2, w - pad2 * 2, h - pad2 * 2);

  // Corner 8-point rosettes
  const corners = [
    [pad, pad],
    [w - pad, pad],
    [w - pad, h - pad],
    [pad, h - pad]
  ];
  const r = Math.max(8, Math.min(w, h) * 0.025);
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = goldColor;
  for (const [cx, cy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? r : r * 0.48;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawPaperGrain(ctx, w, h, rand) {
  ctx.save();
  const count = Math.round((w * h) / 280);
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(255, 250, 238, 0.04)' : 'rgba(15, 18, 15, 0.045)';
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

function drawMountainLayer(ctx, w, h, baseY, amp, color, alpha, rand) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, baseY);
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const x = (i / steps) * w;
    const y = baseY - (Math.sin(i * 0.8 + rand() * 1.4) * 0.5 + 0.5) * amp + (rand() - 0.5) * amp * 0.35;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Layer 1: Instant retina-DPI procedural art on <canvas>.
 */
export function renderProceduralArt(canvas, passage, seedOffset = 0) {
  if (!canvas || !passage) return null;
  const mood = analyzePassageMood(passage.text, passage.bookId, seedOffset);
  const [dark, mid, gold, light] = mood.palette;
  const rand = mulberry32(mood.seed);

  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return mood;

  // Sky / backdrop gradient
  const sky = ctx.createLinearGradient(0, 0, w * 0.35, h);
  sky.addColorStop(0, dark);
  sky.addColorStop(0.55, mid);
  sky.addColorStop(1, dark);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft atmospheric watercolor blooms
  for (let i = 0; i < 6; i++) {
    const bx = rand() * w;
    const by = rand() * h * 0.85;
    const br = (0.22 + rand() * 0.28) * w;
    const bloom = ctx.createRadialGradient(bx, by, br * 0.05, bx, by, br);
    const col = i % 2 === 0 ? gold : light;
    bloom.addColorStop(0, col);
    bloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = 0.09 + rand() * 0.1;
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Primary luminous orb / sun / moon / lantern glow
  const orbX = w * (0.34 + rand() * 0.32);
  const orbY = h * (mood.motif === 'sea' || mood.motif === 'journey' ? 0.56 : 0.42);
  const orbR = Math.min(w, h) * (0.12 + rand() * 0.05);

  const halo = ctx.createRadialGradient(orbX, orbY, orbR * 0.1, orbX, orbY, orbR * 4.2);
  halo.addColorStop(0, light);
  halo.addColorStop(0.28, gold);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.48;
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Motif-specific geometric & painterly silhouettes
  if (mood.motif === 'cosmos' || mood.motif === 'lantern') {
    // Delicate starfield / dust motes
    ctx.save();
    for (let i = 0; i < 75; i++) {
      const sx = rand() * w;
      const sy = rand() * h * (mood.motif === 'cosmos' ? 0.82 : 0.9);
      const sr = 0.8 + rand() * 2.1;
      ctx.globalAlpha = 0.25 + rand() * 0.65;
      ctx.fillStyle = i % 3 === 0 ? gold : light;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (mood.motif === 'cosmos') {
    // Subtle crescent moon
    ctx.save();
    ctx.fillStyle = light;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.arc(orbX, orbY, orbR * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = mid;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(orbX + orbR * 0.28, orbY - orbR * 0.14, orbR * 0.66, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // Soft sun / lantern core
    ctx.save();
    ctx.fillStyle = light;
    ctx.globalAlpha = 0.84;
    ctx.beginPath();
    ctx.arc(orbX, orbY, orbR * 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Diagonal volumetric light rays
  if (mood.motif === 'nur' || mood.motif === 'dome' || mood.motif === 'garden' || mood.motif === 'manuscript') {
    ctx.save();
    for (let i = 0; i < 7; i++) {
      const spread = (i - 3) * 0.16;
      const rayW = w * (0.04 + rand() * 0.05);
      ctx.fillStyle = light;
      ctx.globalAlpha = 0.05 + rand() * 0.045;
      ctx.beginPath();
      ctx.moveTo(orbX, orbY);
      ctx.lineTo(orbX + Math.sin(spread) * h * 1.4 - rayW, h);
      ctx.lineTo(orbX + Math.sin(spread) * h * 1.4 + rayW, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle decorative sacred-geometry rosette behind focal point for dome/manuscript/lantern
  if (mood.motif === 'dome' || mood.motif === 'manuscript' || mood.motif === 'lantern') {
    ctx.save();
    ctx.translate(orbX, orbY);
    ctx.strokeStyle = gold;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1.6;
    const gR = Math.min(w, h) * 0.24;
    for (let i = 0; i < 2; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.strokeRect(-gR / Math.SQRT2, -gR / Math.SQRT2, gR * Math.SQRT2, gR * Math.SQRT2);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, gR * 1.15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Layered horizons
  if (mood.motif === 'sea') {
    const horizonY = h * 0.58;
    const water = ctx.createLinearGradient(0, horizonY, 0, h);
    water.addColorStop(0, mid);
    water.addColorStop(1, dark);
    ctx.fillStyle = water;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Shimmering reflections
    ctx.save();
    for (let i = 0; i < 28; i++) {
      const y = horizonY + 6 + (i / 28) * (h - horizonY - 12);
      const halfW = (0.04 + (i / 28) * 0.16) * w * (0.6 + rand() * 0.8);
      ctx.fillStyle = i % 2 === 0 ? light : gold;
      ctx.globalAlpha = 0.18 + (1 - i / 28) * 0.26;
      ctx.fillRect(orbX - halfW + (rand() - 0.5) * 18, y, halfW * 2, 2.2);
    }
    ctx.restore();
    drawMountainLayer(ctx, w, h, horizonY - 8, h * 0.08, dark, 0.38, rand);
  } else if (mood.motif === 'dome') {
    // Graceful pointed Ottoman arch frame
    ctx.save();
    ctx.strokeStyle = dark;
    ctx.fillStyle = dark;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.moveTo(w * 0.22, h);
    ctx.lineTo(w * 0.22, h * 0.52);
    ctx.quadraticCurveTo(w * 0.22, h * 0.22, w * 0.5, h * 0.12);
    ctx.quadraticCurveTo(w * 0.78, h * 0.22, w * 0.78, h * 0.52);
    ctx.lineTo(w * 0.78, h);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();
  } else {
    drawMountainLayer(ctx, w, h, h * 0.64, h * 0.18, mid, 0.52, rand);
    drawMountainLayer(ctx, w, h, h * 0.74, h * 0.14, dark, 0.72, rand);
    drawMountainLayer(ctx, w, h, h * 0.84, h * 0.09, dark, 0.9, rand);
  }

  // Soft garden/horizon sparkles
  if (mood.motif === 'garden' || mood.motif === 'nur') {
    ctx.save();
    for (let i = 0; i < 32; i++) {
      ctx.globalAlpha = 0.16 + rand() * 0.38;
      ctx.fillStyle = i % 2 === 0 ? light : gold;
      ctx.beginPath();
      ctx.arc(rand() * w, h * (0.28 + rand() * 0.62), 1.4 + rand() * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Paper texture grain + delicate gold tezhip frame
  drawPaperGrain(ctx, w, h, rand);
  drawTezhipFrame(ctx, w, h, gold);

  return mood;
}

/* ==========================================================================
   IndexedDB LRU Cache for Free AI Images (max 40 entries)
   ========================================================================== */

function openArtDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        const store = db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        store.createIndex('ts', 'ts', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function getCachedArtBlob(cacheKey) {
  try {
    const db = await openArtDB();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(cacheKey);
      req.onsuccess = () => resolve(req.result ? req.result.blob : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function putCachedArtBlob(cacheKey, blob) {
  try {
    const db = await openArtDB();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put({ key: cacheKey, blob, ts: Date.now() });

      // LRU eviction beyond MAX_CACHED_IMAGES
      const idx = store.index('ts');
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_CACHED_IMAGES;
        if (excess > 0) {
          let removed = 0;
          idx.openCursor().onsuccess = (ev) => {
            const cursor = ev.target.result;
            if (cursor && removed < excess) {
              cursor.delete();
              removed += 1;
              cursor.continue();
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/* ==========================================================================
   Layer 2: Free FLUX.1-schnell AI Image via Gradio SSE Endpoint
   ========================================================================== */

function extractImageUrlFromSSE(sseText) {
  const lines = sseText.split(/\r?\n/);
  let currentEvent = '';
  for (const line of lines) {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:') && currentEvent === 'complete') {
      const payloadStr = line.slice(5).trim();
      try {
        const parsed = JSON.parse(payloadStr);
        const first = Array.isArray(parsed) ? parsed[0] : parsed;
        if (first && typeof first.url === 'string' && first.url.startsWith('http')) {
          return first.url;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Generates or loads a cached FLUX.1-schnell image for the given passage.
 * Returns { objectUrl, fromCache } or null on graceful fallback.
 */
export async function generateAiArt(passage, seedOffset = 0, externalSignal = null, forceFresh = false) {
  if (!passage) return null;
  const cacheKey = `${passage.id}:s${seedOffset}`;

  if (!forceFresh) {
    const cachedBlob = await getCachedArtBlob(cacheKey);
    if (cachedBlob && cachedBlob.size > 2000) {
      return { objectUrl: URL.createObjectURL(cachedBlob), fromCache: true };
    }
  }

  if (!navigator.onLine) return null;

  const mood = analyzePassageMood(passage.text, passage.bookId, seedOffset);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 28000);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      return null;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const postResp = await fetch(FLUX_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [mood.prompt, mood.seed, false, 640, 400, 4]
      }),
      signal: controller.signal
    });

    if (!postResp.ok) return null;
    const postJson = await postResp.json();
    const eventId = postJson && postJson.event_id;
    if (!eventId) return null;

    const sseResp = await fetch(`${FLUX_API_URL}/${encodeURIComponent(eventId)}`, {
      signal: controller.signal
    });
    if (!sseResp.ok) return null;
    const sseText = await sseResp.text();
    const imageUrl = extractImageUrlFromSSE(sseText);
    if (!imageUrl) return null;

    const imgResp = await fetch(imageUrl, { signal: controller.signal });
    if (!imgResp.ok) return null;
    const blob = await imgResp.blob();
    if (!blob || blob.size < 2000) return null;

    await putCachedArtBlob(cacheKey, blob);
    return { objectUrl: URL.createObjectURL(blob), fromCache: false };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/* ==========================================================================
   Shareable 1080x1350 PNG Quote Card Generator
   ========================================================================== */

function wrapTextLines(ctx, text, maxWidth, maxLines) {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    let last = lines[maxLines - 1];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 6) {
      last = last.slice(0, -1).trim();
    }
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

export async function createShareCardBlob(passage, artElement, citationLabel, isTefeul = false) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Warm parchment background
  ctx.fillStyle = '#F6F1E7';
  ctx.fillRect(0, 0, W, H);

  // Subtle gold outer border
  ctx.strokeStyle = 'rgba(184, 138, 54, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // Top artwork panel
  const artX = 76;
  const artY = 76;
  const artW = W - 152;
  const artH = 560;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(artX, artY, artW, artH, 28);
  ctx.clip();

  if (artElement) {
    const srcW = artElement.naturalWidth || artElement.width || artW;
    const srcH = artElement.naturalHeight || artElement.height || artH;
    const scale = Math.max(artW / srcW, artH / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    ctx.drawImage(artElement, artX + (artW - drawW) / 2, artY + (artH - drawH) / 2, drawW, drawH);
  }
  ctx.restore();

  // Optional badge pill on card
  const badgeText = isTefeul ? '✦ TEFEÜL' : 'RİSALE-İ NUR KÜLLİYATI';
  ctx.font = '600 22px "Plus Jakarta Sans", -apple-system, sans-serif';
  const tw = ctx.measureText(badgeText).width;
  ctx.fillStyle = isTefeul ? '#C5963F' : '#1B4D3E';
  ctx.beginPath();
  ctx.roundRect((W - tw - 48) / 2, artY + artH - 26, tw + 48, 52, 26);
  ctx.fill();
  ctx.fillStyle = isTefeul ? '#1B1306' : '#FFFDF8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, W / 2, artY + artH);

  // Passage excerpt (prefer Turkish paragraphs cleanly)
  const trParas = (passage.paragraphs || []).filter((p) => {
    const ar = (p.match(/[\u0600-\u06FF]/g) || []).length;
    return ar < p.length * 0.35;
  });
  const excerptSource = trParas.join(' ') || passage.text;

  const fontSize = excerptSource.length > 520 ? 31 : excerptSource.length > 340 ? 36 : 41;
  ctx.font = `500 ${fontSize}px "Crimson Pro", Georgia, serif`;
  ctx.fillStyle = '#1F2421';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const maxLines = fontSize <= 31 ? 11 : 9;
  const lines = wrapTextLines(ctx, `“${excerptSource}”`, W - 180, maxLines);
  const lineH = fontSize * 1.48;
  const blockH = lines.length * lineH;
  const availTop = artY + artH + 64;
  const availBottom = H - 205;
  let textY = availTop + Math.max(0, (availBottom - availTop - blockH) / 2);

  for (const line of lines) {
    ctx.fillText(line, W / 2, textY);
    textY += lineH;
  }

  // Divider line
  ctx.strokeStyle = 'rgba(184, 138, 54, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 90, H - 178);
  ctx.lineTo(W / 2 + 90, H - 178);
  ctx.stroke();

  // Citation
  ctx.font = '700 28px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillStyle = '#1B4D3E';
  ctx.textBaseline = 'middle';
  ctx.fillText(citationLabel, W / 2, H - 134);

  // Subtle brand footer
  ctx.font = '500 21px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillStyle = '#6E756F';
  ctx.fillText('Nur Damlası  ·  risaleoku.com', W / 2, H - 86);

  return await new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 0.94);
  });
}
