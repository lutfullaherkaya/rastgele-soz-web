/**
 * Nur Damlası — Risale-i Nur Günlük Okuma & Tefeül PWA
 * Main ES module controller.
 */

import { renderProceduralArt, generateAiArt, createShareCardBlob } from './art.js';
import { annotateElement, clearAnnotations } from './lugat.js';

const STORAGE_KEY = 'nur_damlasi_state_v1';
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN_RE = /[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]/g;

const DEFAULT_STATE = {
  selectedBooks: null, // populated with all 15 book ids once catalog loads
  theme: 'paper',
  fontSize: 19,
  aiArtMode: 'auto', // 'auto' | 'manual' | 'procedural'
  lugatEnabled: false,
  favorites: [], // [{ id, bookId, bookTitle, chapterTitle, page, risaleokuUrl, excerpt, ts, c, s, e }]
  notes: {}, // { [passageId]: string }
  history: [], // [{ id, bookId, bookTitle, chapterTitle, page, risaleokuUrl, excerpt, mode, ts, c, s, e }]
  tefeulLog: [], // [{ id, bookId, bookTitle, chapterTitle, page, risaleokuUrl, excerpt, niyet, ts, c, s, e }]
  recentIds: [], // last 60 random/tefeul passage IDs to reduce repeats
  streak: { count: 0, lastDate: null },
  totalReads: 0
};

let state = loadState();
let catalog = null;
const bookCache = new Map();

let currentPassage = null; // { id, bookId, bookTitle, chapterTitle, chapterIdx, startIdx, endIdx, prevIdx, nextIdx, page, risaleokuUrl, hasDirectPage, paragraphs, text, mode, niyet }
let currentArtSeedOffset = 0;
let currentArtObjectUrl = null;
let currentArtAbort = null;
let isSpeaking = false;
let activeArchiveTab = 'favorites';
let editingNotePassageId = null;
let deferredInstallPrompt = null;
let toastTimer = null;
let draftSelectedBooks = new Set();

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ==========================================================================
   Persistence & Helpers
   ========================================================================== */

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      streak: { ...DEFAULT_STATE.streak, ...(parsed.streak || {}) },
      notes: parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {}
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTurkishDate(d = new Date()) {
  try {
    return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch {
    return todayKey();
  }
}

function formatShortDateTime(ts) {
  try {
    return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  } catch {
    return '';
  }
}

function hashFNV1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function secureRandomInt(max) {
  if (max <= 1) return 0;
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    const limit = Math.floor(0xffffffff / max) * max;
    let r;
    do {
      window.crypto.getRandomValues(arr);
      r = arr[0];
    } while (r >= limit);
    return r % max;
  }
  return Math.floor(Math.random() * max);
}

function isArabicParagraph(text) {
  if (!text) return false;
  const ar = (text.match(ARABIC_RE) || []).length;
  const la = (text.match(LATIN_RE) || []).length;
  return ar > 0 && ar >= la * 0.55;
}

function makeExcerpt(paragraphs) {
  const tr = paragraphs.filter((p) => !isArabicParagraph(p));
  const raw = (tr.join(' ') || paragraphs.join(' ')).replace(/\s+/g, ' ').trim();
  return raw.length > 220 ? `${raw.slice(0, 217).trim()}…` : raw;
}

function showToast(msg, duration = 2600) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, duration);
}

function haptic(ms = 14) {
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch {
    // ignore
  }
}

/* ==========================================================================
   Theme, Typography & Streak
   ========================================================================== */

function applyTheme(theme) {
  const valid = ['paper', 'sepia', 'night'].includes(theme) ? theme : 'paper';
  state.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  const metaTheme = $('#metaThemeColor');
  if (metaTheme) {
    metaTheme.setAttribute('content', valid === 'night' ? '#0F1512' : valid === 'sepia' ? '#EFE3CC' : '#1B4D3E');
  }
  $$('.theme-option').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.themeChoice === valid);
  });
  saveState();
}

function applyFontSize(px) {
  const clamped = Math.min(26, Math.max(16, Number(px) || 19));
  state.fontSize = clamped;
  document.documentElement.style.setProperty('--reading-size', `${clamped}px`);
  const slider = $('#fontSizeSlider');
  if (slider) slider.value = String(clamped);
  const label = $('#fontSizeLabel');
  if (label) label.textContent = `${clamped} px`;
  saveState();
}

function applyAiArtMode(mode) {
  const valid = ['auto', 'manual', 'procedural'].includes(mode) ? mode : 'auto';
  state.aiArtMode = valid;
  $$('.seg-btn[data-ai-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.aiMode === valid);
  });
  saveState();
}

function updateStreak() {
  const today = todayKey();
  const last = state.streak.lastDate;
  if (last === today) return;

  if (last) {
    const d1 = new Date(`${last}T00:00:00`);
    const d2 = new Date(`${today}T00:00:00`);
    const diffDays = Math.round((d2 - d1) / 86400000);
    if (diffDays === 1) {
      state.streak.count = (state.streak.count || 0) + 1;
    } else if (diffDays > 1) {
      state.streak.count = 1;
    }
  } else {
    state.streak.count = 1;
  }
  state.streak.lastDate = today;
  saveState();
  renderStats();
}

function renderStats() {
  const streakCount = state.streak.count || 1;
  $('#streakCount').textContent = String(streakCount);
  $('#statDays').textContent = String(streakCount);
  $('#statRead').textContent = String(state.totalReads || 0);
  $('#statFav').textContent = String(state.favorites.length);
  $('#statTefeul').textContent = String(state.tefeulLog.length);
  $('#favCountBadge').textContent = String(state.favorites.length);
}

/* ==========================================================================
   Corpus Loading & Exact risaleoku.com Deep-Linking
   ========================================================================== */

async function loadCatalog() {
  const resp = await fetch('./data/catalog.json');
  if (!resp.ok) throw new Error('Katalog yüklenemedi');
  catalog = await resp.json();

  const allIds = catalog.books.map((b) => b.id);
  if (!Array.isArray(state.selectedBooks) || state.selectedBooks.length === 0) {
    state.selectedBooks = allIds;
  } else {
    const validSet = new Set(allIds);
    state.selectedBooks = state.selectedBooks.filter((id) => validSet.has(id));
    if (state.selectedBooks.length === 0) state.selectedBooks = allIds;
  }
  saveState();

  $('#corpusStatsText').textContent = `Risale-i Nur Külliyatı · ${catalog.totalBooks} Eser · ${catalog.totalPassages.toLocaleString('tr-TR')} Kısım`;
  updateSelectedBooksBadges();
}

async function loadBook(bookId) {
  if (bookCache.has(bookId)) return bookCache.get(bookId);
  const resp = await fetch(`./data/books/${encodeURIComponent(bookId)}.json`);
  if (!resp.ok) throw new Error(`${bookId} eseri yüklenemedi`);
  const data = await resp.json();
  bookCache.set(bookId, data);
  return data;
}

function getSelectedBookMetas() {
  const set = new Set(state.selectedBooks);
  const list = catalog.books.filter((b) => set.has(b.id));
  return list.length > 0 ? list : catalog.books;
}

function updateSelectedBooksBadges() {
  if (!catalog) return;
  const sel = getSelectedBookMetas().length;
  const total = catalog.books.length;
  $('#dnavBooksCount').textContent = `${sel}/${total}`;
  $('#bnavBooksCount').textContent = String(sel);
  $('#tefeulBookCount').textContent = String(sel);
  $('#booksSelectionSummary').textContent = `${sel} / ${total} eser seçili`;
}

function buildSourceLink(bookMeta, chapter, startIdx) {
  const code = chapter.bc || bookMeta.risaleokuCode;
  if (!code || !chapter.sp) {
    // Standalone Küçük Kitaplar fallback opens the Küçük Kitaplar shelf on risaleoku.com
    return {
      url: 'https://risaleoku.com/?raf=50',
      page: null,
      hasDirectPage: false
    };
  }
  const sp = Number(chapter.sp);
  const ep = Number(chapter.ep || sp);
  const totalParas = Math.max(1, chapter.p.length - 1);
  const ratio = Math.min(1, Math.max(0, startIdx / totalParas));
  const page = Math.max(1, Math.round(sp + ratio * Math.max(0, ep - sp)));
  return {
    url: `https://risaleoku.com/#reader/${code}?page=${page}`,
    page,
    hasDirectPage: true
  };
}

function buildPassageObject(bookMeta, bookData, passageIndex, mode = 'random', niyet = '') {
  const span = bookData.passages[passageIndex];
  const [chIdx, startIdx, endIdx] = span;
  const chapter = bookData.chapters[chIdx];
  const paragraphs = chapter.p.slice(startIdx, endIdx + 1);
  const src = buildSourceLink(bookMeta, chapter, startIdx);

  return {
    id: `${bookMeta.id}:${chIdx}:${startIdx}-${endIdx}`,
    bookId: bookMeta.id,
    bookTitle: bookMeta.title,
    chapterTitle: chapter.t,
    chapterIdx: chIdx,
    passageIndex,
    startIdx,
    endIdx,
    prevIdx: startIdx,
    nextIdx: endIdx,
    page: src.page,
    risaleokuUrl: src.url,
    hasDirectPage: src.hasDirectPage,
    paragraphs,
    text: paragraphs.join('\n\n'),
    mode,
    niyet: niyet || '',
    bookData
  };
}

function pickWeightedBook(metas, seedNum = null) {
  const totalWeight = metas.reduce((acc, b) => acc + Math.max(1, b.passageCount), 0);
  const target = seedNum !== null ? seedNum % totalWeight : secureRandomInt(totalWeight);
  let running = 0;
  for (const m of metas) {
    running += Math.max(1, m.passageCount);
    if (target < running) return m;
  }
  return metas[0];
}

async function showDailyPassage() {
  const metas = getSelectedBookMetas();
  const seedStr = `${todayKey()}|${metas.map((m) => m.id).sort().join(',')}`;
  const h1 = hashFNV1a(seedStr);
  const h2 = hashFNV1a(`${seedStr}#p`);
  const bookMeta = pickWeightedBook(metas, h1);
  const bookData = await loadBook(bookMeta.id);
  const pIdx = h2 % bookData.passages.length;
  const passage = buildPassageObject(bookMeta, bookData, pIdx, 'daily');
  renderPassage(passage, { recordHistory: true });
}

async function showRandomPassage(mode = 'random', niyet = '') {
  const metas = getSelectedBookMetas();
  const recentSet = new Set(state.recentIds || []);
  let chosen = null;

  // Up to 5 tries to avoid repeating one of the last 60 passages
  for (let attempt = 0; attempt < 5; attempt++) {
    const bookMeta = pickWeightedBook(metas);
    const bookData = await loadBook(bookMeta.id);
    const pIdx = secureRandomInt(bookData.passages.length);
    const candidate = buildPassageObject(bookMeta, bookData, pIdx, mode, niyet);
    chosen = candidate;
    if (!recentSet.has(candidate.id)) break;
  }

  // Remember recent ID
  state.recentIds = [chosen.id, ...(state.recentIds || []).filter((x) => x !== chosen.id)].slice(0, 60);
  state.totalReads = (state.totalReads || 0) + 1;
  saveState();

  renderPassage(chosen, { recordHistory: true, recordTefeul: mode === 'tefeul' });
}

async function openSpecificPassage(entry, mode = 'archive') {
  try {
    const bookMeta = catalog.books.find((b) => b.id === entry.bookId);
    if (!bookMeta) {
      showToast('Bu eser bulunamadı.');
      return;
    }
    const bookData = await loadBook(bookMeta.id);
    const chapter = bookData.chapters[entry.c];
    if (!chapter) {
      showToast('Bölüm bulunamadı.');
      return;
    }
    const s = Math.max(0, Math.min(chapter.p.length - 1, entry.s));
    const e = Math.max(s, Math.min(chapter.p.length - 1, entry.e));
    const paragraphs = chapter.p.slice(s, e + 1);
    const src = buildSourceLink(bookMeta, chapter, s);
    const passage = {
      id: `${bookMeta.id}:${entry.c}:${s}-${e}`,
      bookId: bookMeta.id,
      bookTitle: bookMeta.title,
      chapterTitle: chapter.t,
      chapterIdx: entry.c,
      startIdx: s,
      endIdx: e,
      prevIdx: s,
      nextIdx: e,
      page: src.page,
      risaleokuUrl: src.url,
      hasDirectPage: src.hasDirectPage,
      paragraphs,
      text: paragraphs.join('\n\n'),
      mode: entry.niyet ? 'tefeul' : mode,
      niyet: entry.niyet || '',
      bookData
    };
    closeAllSheets();
    renderPassage(passage, { recordHistory: false });
  } catch {
    showToast('Kısım yüklenirken bir hata oluştu.');
  }
}

/* ==========================================================================
   Rendering Passage & Artwork
   ========================================================================== */

function stopSpeaking() {
  try {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
  isSpeaking = false;
  $('#btnSpeak').setAttribute('aria-pressed', 'false');
  $('#btnSpeakLabel').textContent = 'Dinle';
}

function renderParagraphStack(container, paragraphs, markLead = false) {
  container.innerHTML = '';
  let leadDone = false;
  for (const raw of paragraphs) {
    const p = document.createElement('p');
    const isAr = isArabicParagraph(raw);
    if (isAr) {
      p.classList.add('is-arabic');
      p.setAttribute('lang', 'ar');
    } else if (markLead && !leadDone) {
      p.classList.add('lead-para');
      leadDone = true;
    }
    p.textContent = raw;
    container.appendChild(p);
  }
  if (state.lugatEnabled) {
    annotateElement(container);
  }
}

function updateContextButtons() {
  if (!currentPassage) return;
  const ch = currentPassage.bookData.chapters[currentPassage.chapterIdx];
  const hasPrev = currentPassage.prevIdx > 0;
  const hasNext = currentPassage.nextIdx < ch.p.length - 1;
  $('#prevContextBar').hidden = !hasPrev;
  $('#nextContextBar').hidden = !hasNext;
}

function updateFavoriteButton() {
  if (!currentPassage) return;
  const isFav = state.favorites.some((f) => f.id === currentPassage.id);
  const btn = $('#btnFavorite');
  btn.setAttribute('aria-pressed', String(isFav));
  btn.title = isFav ? 'Favorilerden çıkar' : 'Favorilere ekle';
  btn.querySelector('span').textContent = isFav ? 'Kaydedildi' : 'Kaydet';
}

function updateNotePreview() {
  if (!currentPassage) return;
  const note = state.notes[currentPassage.id];
  const box = $('#notePreview');
  if (note && note.trim()) {
    $('#notePreviewText').textContent = note;
    box.hidden = false;
  } else {
    box.hidden = true;
  }
}

function updateNavActiveState(mode) {
  const isDaily = mode === 'daily';
  const isTefeul = mode === 'tefeul';
  $('#bnavDaily').classList.toggle('is-active', isDaily);
  $('#dnavDaily').classList.toggle('is-active', isDaily);
  $('#bnavTefeul').classList.toggle('is-active', isTefeul);
}

function revokeCurrentArtUrl() {
  if (currentArtObjectUrl) {
    URL.revokeObjectURL(currentArtObjectUrl);
    currentArtObjectUrl = null;
  }
}

async function triggerAiArtForCurrent(forceFresh = false) {
  if (!currentPassage) return;
  if (currentArtAbort) {
    currentArtAbort.abort();
    currentArtAbort = null;
  }

  const artImg = $('#artImage');
  const statusEl = $('#artStatus');
  const statusText = $('#artStatusText');
  const genBtn = $('#btnGenArt');
  const genLabel = $('#btnGenArtLabel');

  const controller = new AbortController();
  currentArtAbort = controller;
  const passageSnapshotId = currentPassage.id;
  const seedSnapshot = currentArtSeedOffset;

  genBtn.disabled = true;
  statusText.textContent = forceFresh ? 'Yeni görsel üretiliyor…' : 'AI görsel çiziliyor…';
  statusEl.hidden = false;

  const result = await generateAiArt(currentPassage, seedSnapshot, controller.signal, forceFresh);

  // Stale request guard
  if (controller.signal.aborted || !currentPassage || currentPassage.id !== passageSnapshotId || currentArtSeedOffset !== seedSnapshot) {
    if (result && result.objectUrl) URL.revokeObjectURL(result.objectUrl);
    return;
  }

  genBtn.disabled = false;
  statusEl.hidden = true;

  if (result && result.objectUrl) {
    revokeCurrentArtUrl();
    currentArtObjectUrl = result.objectUrl;
    artImg.src = result.objectUrl;
    artImg.hidden = false;
    requestAnimationFrame(() => artImg.classList.add('is-visible'));
    genLabel.textContent = 'Yenile';
  } else if (forceFresh) {
    showToast('AI görsel şu an meşgul, yerel tezhip çizimi gösteriliyor.');
  }
}

function renderPassageArtwork(passage, seedOffset = 0) {
  if (currentArtAbort) {
    currentArtAbort.abort();
    currentArtAbort = null;
  }
  currentArtSeedOffset = seedOffset;
  revokeCurrentArtUrl();

  const artImg = $('#artImage');
  artImg.classList.remove('is-visible');
  artImg.removeAttribute('src');
  artImg.hidden = true;
  $('#artStatus').hidden = true;
  $('#btnGenArt').disabled = false;
  $('#btnGenArtLabel').textContent = 'AI Görsel';

  // Layer 1: 0ms instant procedural watercolor + tezhip art
  const canvas = $('#artCanvas');
  const mood = renderProceduralArt(canvas, passage, seedOffset);
  if (mood) {
    $('#artMotifLabel').textContent = mood.label;
  }

  // Layer 2: Auto FLUX AI image when enabled
  if (state.aiArtMode === 'auto') {
    triggerAiArtForCurrent(false);
  }
}

function renderPassage(passage, { recordHistory = false, recordTefeul = false } = {}) {
  stopSpeaking();
  hideLugatPopover();
  currentPassage = passage;

  // Trigger subtle card reveal animation
  const card = $('#readingCard');
  card.classList.remove('is-entering');
  void card.offsetWidth;
  card.classList.add('is-entering');

  // Mode pill
  const modeBadge = $('#modeBadge');
  const modeText = $('#modeText');
  modeBadge.classList.toggle('is-tefeul', passage.mode === 'tefeul');
  if (passage.mode === 'daily') {
    modeText.textContent = `Günün Kısmı · ${formatTurkishDate()}`;
  } else if (passage.mode === 'tefeul') {
    modeText.textContent = 'Tefeül';
  } else if (passage.mode === 'archive') {
    modeText.textContent = 'Arşivden';
  } else {
    modeText.textContent = 'Rastgele Kısım';
  }
  updateNavActiveState(passage.mode);

  // Tefeül seal banner
  const tefeulBanner = $('#tefeulBanner');
  if (passage.mode === 'tefeul') {
    tefeulBanner.hidden = false;
    const niyetEl = $('#tefeulNiyetText');
    if (passage.niyet && passage.niyet.trim()) {
      niyetEl.textContent = `Niyet: “${passage.niyet.trim()}”`;
      niyetEl.hidden = false;
    } else {
      niyetEl.hidden = true;
    }
  } else {
    tefeulBanner.hidden = true;
  }

  // Citation headers
  const pageText = passage.page ? `s. ${passage.page}` : '';
  const topParts = [passage.bookTitle, passage.chapterTitle, pageText].filter(Boolean);
  $('#citationTop').textContent = topParts.join(' · ');
  $('#citationBook').textContent = passage.bookTitle;
  $('#citationSub').textContent = [passage.chapterTitle, pageText ? `Sayfa ${passage.page}` : 'risaleoku.com'].filter(Boolean).join(' · ');

  // Source deep-link button
  const srcLink = $('#btnSourceLink');
  srcLink.href = passage.risaleokuUrl;
  srcLink.querySelector('.btn-source-text').textContent = passage.hasDirectPage
    ? `risaleoku.com'da Oku (s. ${passage.page})`
    : `risaleoku.com'da Kitaplığı Aç`;
  $('#shareSourceUrlPreview').textContent = passage.risaleokuUrl;

  // Context resets
  $('#prevContextText').hidden = true;
  $('#prevContextText').innerHTML = '';
  $('#nextContextText').hidden = true;
  $('#nextContextText').innerHTML = '';
  updateContextButtons();

  // Render passage body
  renderParagraphStack($('#passageContent'), passage.paragraphs, true);

  // Render instant artwork (+ optional free AI cross-fade)
  renderPassageArtwork(passage, 0);

  // Favorite & note
  updateFavoriteButton();
  updateNotePreview();

  // Update history / tefeül logs
  const summary = {
    id: passage.id,
    bookId: passage.bookId,
    bookTitle: passage.bookTitle,
    chapterTitle: passage.chapterTitle,
    page: passage.page,
    risaleokuUrl: passage.risaleokuUrl,
    excerpt: makeExcerpt(passage.paragraphs),
    c: passage.chapterIdx,
    s: passage.startIdx,
    e: passage.endIdx,
    mode: passage.mode,
    niyet: passage.niyet || '',
    ts: Date.now()
  };

  if (recordHistory) {
    state.history = [summary, ...state.history.filter((h) => h.id !== summary.id)].slice(0, 60);
    saveState();
  }
  if (recordTefeul) {
    state.tefeulLog = [summary, ...state.tefeulLog].slice(0, 40);
    saveState();
  }
  renderStats();

  // Scroll smoothly to top when switching passages
  if (window.scrollY > 120) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/* ==========================================================================
   Context Expansion ("Öncesini Göster" / "Devamını Oku")
   ========================================================================== */

function expandPrev() {
  if (!currentPassage) return;
  const ch = currentPassage.bookData.chapters[currentPassage.chapterIdx];
  if (currentPassage.prevIdx <= 0) return;

  const newIdx = Math.max(0, currentPassage.prevIdx - 2);
  currentPassage.prevIdx = newIdx;
  const slice = ch.p.slice(newIdx, currentPassage.startIdx);
  const box = $('#prevContextText');
  renderParagraphStack(box, slice, false);
  box.hidden = false;
  updateContextButtons();
}

function expandNext() {
  if (!currentPassage) return;
  const ch = currentPassage.bookData.chapters[currentPassage.chapterIdx];
  if (currentPassage.nextIdx >= ch.p.length - 1) return;

  const newIdx = Math.min(ch.p.length - 1, currentPassage.nextIdx + 2);
  currentPassage.nextIdx = newIdx;
  const slice = ch.p.slice(currentPassage.endIdx + 1, newIdx + 1);
  const box = $('#nextContextText');
  renderParagraphStack(box, slice, false);
  box.hidden = false;
  updateContextButtons();
}

/* ==========================================================================
   Lûgat Toggle & Popover
   ========================================================================== */

function applyLugatState() {
  const btn = $('#btnLugatToggle');
  const chk = $('#chkLugat');
  btn.setAttribute('aria-pressed', String(state.lugatEnabled));
  chk.checked = Boolean(state.lugatEnabled);

  const targets = [$('#passageContent'), $('#prevContextText'), $('#nextContextText')];
  if (state.lugatEnabled) {
    let total = 0;
    targets.forEach((el) => {
      clearAnnotations(el);
      total += annotateElement(el);
    });
    return total;
  } else {
    targets.forEach((el) => clearAnnotations(el));
    hideLugatPopover();
    return 0;
  }
}

function showLugatPopover(wordBtn) {
  const pop = $('#lugatPopover');
  $$('.lugat-word.is-active').forEach((el) => el.classList.remove('is-active'));
  wordBtn.classList.add('is-active');

  $('#lugatWordTitle').textContent = wordBtn.dataset.word || wordBtn.textContent;
  $('#lugatWordMeaning').textContent = wordBtn.dataset.meaning || '';
  pop.hidden = false;

  const rect = wordBtn.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  let top = rect.bottom + 8;
  let left = rect.left + rect.width / 2 - popRect.width / 2;

  if (top + popRect.height > window.innerHeight - 90) {
    top = Math.max(12, rect.top - popRect.height - 8);
  }
  left = Math.max(12, Math.min(window.innerWidth - popRect.width - 12, left));

  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
}

function hideLugatPopover() {
  const pop = $('#lugatPopover');
  if (pop) pop.hidden = true;
  $$('.lugat-word.is-active').forEach((el) => el.classList.remove('is-active'));
}

/* ==========================================================================
   Sheets & Modals
   ========================================================================== */

let openSheetId = null;

function openSheet(id) {
  closeAllSheets();
  hideLugatPopover();
  const sheet = $(`#${id}`);
  if (!sheet) return;
  $('#sheetBackdrop').hidden = false;
  sheet.hidden = false;
  openSheetId = id;
  document.body.style.overflow = 'hidden';
}

function closeAllSheets() {
  $$('.sheet').forEach((s) => (s.hidden = true));
  $('#sheetBackdrop').hidden = true;
  openSheetId = null;
  document.body.style.overflow = '';
}

function openBooksSheet() {
  if (!catalog) return;
  draftSelectedBooks = new Set(getSelectedBookMetas().map((b) => b.id));
  renderBookSelectionList();
  openSheet('sheetBooks');
}

function renderBookSelectionList() {
  const listEl = $('#bookList');
  listEl.innerHTML = '';
  for (const b of catalog.books) {
    const selected = draftSelectedBooks.has(b.id);
    const label = document.createElement('label');
    label.className = `book-item${selected ? ' is-selected' : ''}`;

    const swatch = document.createElement('span');
    swatch.className = 'book-swatch';
    swatch.style.background = `linear-gradient(180deg, ${b.palette[0]}, ${b.palette[1]})`;

    const info = document.createElement('span');
    info.className = 'book-info';
    const title = document.createElement('strong');
    title.textContent = b.title;
    const sub = document.createElement('small');
    sub.textContent = `${b.subtitle} · ${b.passageCount.toLocaleString('tr-TR')} kısım`;
    info.append(title, sub);

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'book-check';
    check.checked = selected;
    check.addEventListener('change', () => {
      if (check.checked) {
        draftSelectedBooks.add(b.id);
      } else {
        draftSelectedBooks.delete(b.id);
      }
      label.classList.toggle('is-selected', check.checked);
      $('#booksSelectionSummary').textContent = `${draftSelectedBooks.size} / ${catalog.books.length} eser seçili`;
    });

    label.append(swatch, info, check);
    listEl.appendChild(label);
  }
  $('#booksSelectionSummary').textContent = `${draftSelectedBooks.size} / ${catalog.books.length} eser seçili`;
}

function applyBookPreset(preset) {
  if (!catalog) return;
  if (preset === 'all') {
    draftSelectedBooks = new Set(catalog.books.map((b) => b.id));
  } else {
    draftSelectedBooks = new Set(catalog.books.filter((b) => b.group === preset).map((b) => b.id));
  }
  renderBookSelectionList();
}

function openArchiveSheet(tab = activeArchiveTab) {
  activeArchiveTab = tab;
  $$('.tab-btn[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  renderArchiveList();
  openSheet('sheetArchive');
}

function renderArchiveList() {
  const listEl = $('#archiveList');
  listEl.innerHTML = '';

  let items = [];
  let emptyText = '';
  if (activeArchiveTab === 'favorites') {
    items = state.favorites;
    emptyText = 'Henüz favori eklemediniz. Beğendiğiniz bir kısmı kalp simgesiyle kaydedebilirsiniz.';
  } else if (activeArchiveTab === 'history') {
    items = state.history;
    emptyText = 'Okuma geçmişiniz burada görünecek.';
  } else {
    items = state.tefeulLog;
    emptyText = 'Henüz tefeül açmadınız. Kalbinizi toparlayıp ilk tefeülünüzü açabilirsiniz.';
  }

  if (!items || items.length === 0) {
    const div = document.createElement('div');
    div.className = 'archive-empty';
    div.textContent = emptyText;
    listEl.appendChild(div);
    return;
  }

  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'archive-card';

    const head = document.createElement('div');
    head.className = 'archive-card-head';
    const strong = document.createElement('strong');
    strong.textContent = [item.bookTitle, item.chapterTitle, item.page ? `s. ${item.page}` : ''].filter(Boolean).join(' · ');
    const time = document.createElement('span');
    time.textContent = formatShortDateTime(item.ts);
    head.append(strong, time);

    const excerpt = document.createElement('p');
    excerpt.className = 'archive-excerpt';
    excerpt.textContent = item.excerpt;

    card.append(head, excerpt);

    if (item.niyet) {
      const niyetP = document.createElement('div');
      niyetP.className = 'archive-niyet';
      niyetP.textContent = `Niyet: “${item.niyet}”`;
      card.appendChild(niyetP);
    }

    const noteVal = state.notes[item.id];
    if (noteVal && noteVal.trim() && activeArchiveTab === 'favorites') {
      const nDiv = document.createElement('div');
      nDiv.className = 'archive-niyet';
      nDiv.textContent = `Not: ${noteVal}`;
      card.appendChild(nDiv);
    }

    const actions = document.createElement('div');
    actions.className = 'archive-card-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'mini-btn primary';
    openBtn.textContent = 'Oku';
    openBtn.addEventListener('click', () => openSpecificPassage(item, activeArchiveTab === 'tefeul' ? 'tefeul' : 'archive'));
    actions.appendChild(openBtn);

    if (activeArchiveTab === 'favorites') {
      const noteBtn = document.createElement('button');
      noteBtn.type = 'button';
      noteBtn.className = 'mini-btn';
      noteBtn.textContent = noteVal ? 'Notu Düzenle' : 'Not Ekle';
      noteBtn.addEventListener('click', () => openNoteEditor(item.id, `${item.bookTitle} · ${item.chapterTitle}`));
      actions.appendChild(noteBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn danger';
      delBtn.textContent = 'Kaldır';
      delBtn.addEventListener('click', () => {
        state.favorites = state.favorites.filter((f) => f.id !== item.id);
        saveState();
        renderStats();
        updateFavoriteButton();
        renderArchiveList();
      });
      actions.appendChild(delBtn);
    }

    card.appendChild(actions);
    listEl.appendChild(card);
  }
}

function openNoteEditor(passageId, subLabel) {
  editingNotePassageId = passageId;
  $('#noteCitationSub').textContent = subLabel || 'Kişisel tefekkür notunuz';
  $('#noteEditorInput').value = state.notes[passageId] || '';
  openSheet('sheetNote');
  setTimeout(() => $('#noteEditorInput').focus(), 200);
}

/* ==========================================================================
   Actions: Favorite, TTS, Copy, Share, Share Card PNG, Install
   ========================================================================== */

function toggleFavorite() {
  if (!currentPassage) return;
  const idx = state.favorites.findIndex((f) => f.id === currentPassage.id);
  if (idx >= 0) {
    state.favorites.splice(idx, 1);
    showToast('Favorilerden çıkarıldı.');
  } else {
    state.favorites.unshift({
      id: currentPassage.id,
      bookId: currentPassage.bookId,
      bookTitle: currentPassage.bookTitle,
      chapterTitle: currentPassage.chapterTitle,
      page: currentPassage.page,
      risaleokuUrl: currentPassage.risaleokuUrl,
      excerpt: makeExcerpt(currentPassage.paragraphs),
      c: currentPassage.chapterIdx,
      s: currentPassage.startIdx,
      e: currentPassage.endIdx,
      ts: Date.now()
    });
    showToast('Favorilere kaydedildi.');
    haptic(18);
  }
  saveState();
  updateFavoriteButton();
  renderStats();
}

function toggleSpeak() {
  if (!currentPassage) return;
  if (!('speechSynthesis' in window)) {
    showToast('Tarayıcınız sesli okumayı desteklemiyor.');
    return;
  }
  if (isSpeaking) {
    stopSpeaking();
    return;
  }

  const trText = currentPassage.paragraphs.filter((p) => !isArabicParagraph(p)).join('. ');
  if (!trText.trim()) {
    showToast('Sesli okunacak Türkçe metin bulunamadı.');
    return;
  }

  stopSpeaking();
  const utter = new SpeechSynthesisUtterance(trText);
  utter.lang = 'tr-TR';
  utter.rate = 0.94;
  const voices = window.speechSynthesis.getVoices();
  const trVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('tr'));
  if (trVoice) utter.voice = trVoice;

  utter.onend = () => stopSpeaking();
  utter.onerror = () => stopSpeaking();

  isSpeaking = true;
  $('#btnSpeak').setAttribute('aria-pressed', 'true');
  $('#btnSpeakLabel').textContent = 'Durdur';
  window.speechSynthesis.speak(utter);
}

function buildPlainShareText() {
  if (!currentPassage) return '';
  const cite = [currentPassage.bookTitle, currentPassage.chapterTitle, currentPassage.page ? `s. ${currentPassage.page}` : ''].filter(Boolean).join(' · ');
  return `${currentPassage.text}\n\n— ${cite}\n${currentPassage.risaleokuUrl}`;
}

async function copyText(text, okMsg = 'Panoya kopyalandı.') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(okMsg);
  }
}

async function sharePassageText() {
  const text = buildPlainShareText();
  if (navigator.share) {
    try {
      await navigator.share({
        title: `${currentPassage.bookTitle} — Nur Damlası`,
        text
      });
      closeAllSheets();
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  await copyText(text, 'Paylaşım metni panoya kopyalandı.');
  closeAllSheets();
}

async function shareOrDownloadImageCard() {
  if (!currentPassage) return;
  showToast('Görsel kart hazırlanıyor…');
  const artImg = $('#artImage');
  const artEl = !artImg.hidden && artImg.classList.contains('is-visible') && artImg.naturalWidth > 0 ? artImg : $('#artCanvas');
  const cite = [currentPassage.bookTitle, currentPassage.chapterTitle, currentPassage.page ? `s. ${currentPassage.page}` : ''].filter(Boolean).join(' · ');
  const blob = await createShareCardBlob(currentPassage, artEl, cite, currentPassage.mode === 'tefeul');
  if (!blob) {
    showToast('Görsel kart oluşturulamadı.');
    return;
  }

  const fileName = `nur-damlasi-${currentPassage.bookId}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: cite,
        files: [file]
      });
      closeAllSheets();
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }

  // Fallback: direct PNG download
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast('Görsel kart indirildi.');
  closeAllSheets();
}

function setupPwaInstall() {
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

  if (!isStandalone) {
    $('#btnInstall').hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('#btnInstall').hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    $('#btnInstall').hidden = true;
    closeAllSheets();
    showToast('Nur Damlası cihazınıza yüklendi!');
  });

  const openInstallGuide = () => {
    $('#installNativeBox').hidden = !deferredInstallPrompt;
    $('#installIosBox').hidden = isStandalone || Boolean(deferredInstallPrompt && !isIOS);
    $('#installAlreadyBox').hidden = !isStandalone;
    if (!deferredInstallPrompt && !isStandalone && !isIOS) {
      $('#installIosBox').hidden = false;
    }
    openSheet('sheetInstall');
  };

  $('#btnInstall').addEventListener('click', openInstallGuide);
  $('#btnFooterInstall').addEventListener('click', openInstallGuide);

  $('#btnTriggerNativeInstall').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    closeAllSheets();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration skipped on unsupported contexts
    });
  }
}

/* ==========================================================================
   Event Wiring
   ========================================================================== */

function bindEvents() {
  $('#btnHome').addEventListener('click', () => showDailyPassage());

  // Navigation buttons (mobile bottom + desktop top rail)
  $$('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.action;
      if (act === 'daily') showDailyPassage();
      else if (act === 'random') {
        haptic(12);
        showRandomPassage('random');
      } else if (act === 'tefeul') {
        $('#tefeulNiyetInput').value = '';
        openSheet('sheetTefeul');
      } else if (act === 'books') {
        openBooksSheet();
      } else if (act === 'archive') {
        openArchiveSheet(activeArchiveTab);
      }
    });
  });

  // Tefeül perform action
  $('#btnPerformTefeul').addEventListener('click', async () => {
    const niyet = $('#tefeulNiyetInput').value.trim();
    const emblem = $('#tefeulEmblem');
    emblem.classList.remove('is-spinning');
    void emblem.offsetWidth;
    emblem.classList.add('is-spinning');
    haptic([20, 40, 20]);

    const btn = $('#btnPerformTefeul');
    btn.disabled = true;
    await new Promise((r) => setTimeout(r, 420));
    closeAllSheets();
    btn.disabled = false;
    await showRandomPassage('tefeul', niyet);
  });

  // Books sheet presets & apply
  $$('.preset-chip[data-preset]').forEach((chip) => {
    chip.addEventListener('click', () => applyBookPreset(chip.dataset.preset));
  });

  $('#btnApplyBooks').addEventListener('click', () => {
    if (draftSelectedBooks.size === 0) {
      showToast('Lütfen en az bir eser seçin.');
      return;
    }
    state.selectedBooks = Array.from(draftSelectedBooks);
    saveState();
    updateSelectedBooksBadges();
    closeAllSheets();
    showToast(`${state.selectedBooks.length} eser seçildi.`);
    if (currentPassage && !draftSelectedBooks.has(currentPassage.bookId)) {
      showRandomPassage('random');
    } else if (currentPassage && currentPassage.mode === 'daily') {
      showDailyPassage();
    }
  });

  // Archive tabs
  $$('.tab-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => openArchiveSheet(btn.dataset.tab));
  });

  // Settings controls
  $('#btnSettings').addEventListener('click', () => {
    renderStats();
    openSheet('sheetSettings');
  });

  $$('.theme-option').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  });

  $('#fontSizeSlider').addEventListener('input', (e) => applyFontSize(e.target.value));
  $('#btnFontDec').addEventListener('click', () => applyFontSize(state.fontSize - 1));
  $('#btnFontInc').addEventListener('click', () => applyFontSize(state.fontSize + 1));

  $$('.seg-btn[data-ai-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyAiArtMode(btn.dataset.aiMode);
      if (btn.dataset.aiMode === 'auto' && currentPassage && $('#artImage').hidden) {
        triggerAiArtForCurrent(false);
      }
    });
  });

  const handleLugatToggle = () => {
    state.lugatEnabled = !state.lugatEnabled;
    saveState();
    const count = applyLugatState();
    showToast(
      state.lugatEnabled
        ? count > 0
          ? `Lûgat açıldı (${count} kelime işaretlendi).`
          : 'Lûgat açıldı.'
        : 'Lûgat kapatıldı.'
    );
  };
  $('#btnLugatToggle').addEventListener('click', handleLugatToggle);
  $('#chkLugat').addEventListener('change', (e) => {
    state.lugatEnabled = e.target.checked;
    saveState();
    applyLugatState();
  });

  // Artwork controls
  $('#btnGenArt').addEventListener('click', () => {
    const alreadyHasAi = !$('#artImage').hidden && $('#artImage').classList.contains('is-visible');
    if (alreadyHasAi) {
      currentArtSeedOffset += 1;
      renderProceduralArt($('#artCanvas'), currentPassage, currentArtSeedOffset);
      triggerAiArtForCurrent(true);
    } else {
      triggerAiArtForCurrent(false);
    }
  });
  $('#btnSaveCard').addEventListener('click', () => shareOrDownloadImageCard());

  // Context expand
  $('#btnExpandPrev').addEventListener('click', expandPrev);
  $('#btnExpandNext').addEventListener('click', expandNext);

  // Reading card actions
  $('#btnFavorite').addEventListener('click', toggleFavorite);
  $('#btnSpeak').addEventListener('click', toggleSpeak);
  $('#btnCopy').addEventListener('click', () => copyText(buildPlainShareText(), 'Kısım panoya kopyalandı.'));
  $('#btnShare').addEventListener('click', () => openSheet('sheetShare'));
  $('#btnShareText').addEventListener('click', sharePassageText);
  $('#btnShareImage').addEventListener('click', shareOrDownloadImageCard);
  $('#btnCopySourceUrl').addEventListener('click', () => {
    if (currentPassage) copyText(currentPassage.risaleokuUrl, 'Kaynak bağlantısı kopyalandı.');
    closeAllSheets();
  });

  // Note editor
  $('#btnEditCurrentNote').addEventListener('click', () => {
    if (!currentPassage) return;
    openNoteEditor(currentPassage.id, `${currentPassage.bookTitle} · ${currentPassage.chapterTitle}`);
  });
  $('#btnSaveNote').addEventListener('click', () => {
    if (!editingNotePassageId) return;
    const val = $('#noteEditorInput').value.trim();
    if (val) state.notes[editingNotePassageId] = val;
    else delete state.notes[editingNotePassageId];
    saveState();
    updateNotePreview();
    closeAllSheets();
    showToast('Not kaydedildi.');
  });
  $('#btnDeleteNote').addEventListener('click', () => {
    if (!editingNotePassageId) return;
    delete state.notes[editingNotePassageId];
    saveState();
    updateNotePreview();
    closeAllSheets();
    showToast('Not silindi.');
  });

  // Close sheets
  $('#sheetBackdrop').addEventListener('click', closeAllSheets);
  $$('[data-close-sheet]').forEach((btn) => btn.addEventListener('click', closeAllSheets));

  // Lûgat popover delegation
  document.addEventListener('click', (e) => {
    const wordBtn = e.target.closest('.lugat-word');
    if (wordBtn) {
      e.stopPropagation();
      showLugatPopover(wordBtn);
      return;
    }
    if (!e.target.closest('#lugatPopover')) {
      hideLugatPopover();
    }
  });
  $('#btnCloseLugatPop').addEventListener('click', hideLugatPopover);

  // Desktop keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#lugatPopover').hidden) hideLugatPopover();
      else if (openSheetId) closeAllSheets();
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || openSheetId) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === 'r') showRandomPassage('random');
    else if (k === 'g') showDailyPassage();
    else if (k === 't') {
      $('#tefeulNiyetInput').value = '';
      openSheet('sheetTefeul');
    } else if (k === 'k') openBooksSheet();
    else if (k === 'f') toggleFavorite();
    else if (k === 'l') handleLugatToggle();
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */

async function init() {
  applyTheme(state.theme);
  applyFontSize(state.fontSize);
  applyAiArtMode(state.aiArtMode);
  applyLugatState();
  updateStreak();
  bindEvents();
  setupPwaInstall();

  try {
    await loadCatalog();
    await showDailyPassage();
  } catch (err) {
    console.error(err);
    $('#passageContent').innerHTML =
      '<p>Külliyat verileri yüklenemedi. Lütfen internet bağlantınızı kontrol edip sayfayı yenileyin.</p>';
    showToast('Veriler yüklenirken bir sorun oluştu.');
  }
}

init();
