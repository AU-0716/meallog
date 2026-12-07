import { FOODS, FOOD_ORDER, SETS, DAY_SETS, DINNERS, SLOTS, GOAL } from './presets.js';
import { firebaseConfig, isConfigured } from './firebase-config.js';

/* ========== 状態 ========== */
const LS_DATA = 'mealLog.data.v2';
const LS_LOCAL = 'mealLog.localOnly';
const CDN = 'https://www.gstatic.com/firebasejs/10.12.5/';

const state = { days: {}, custom: [], mysets: [] };
let cur = keyOf(new Date());
let fb = null;            // Firebase（Firestore）への参照
let unsubDays = null, unsubCustom = null, unsubMysets = null;
const pendingDays = new Set();
let pendingCustom = false, pendingMysets = false;
const uploading = new Map();     // アップロード中のプレースホルダ
const photoCache = new Map();    // 写真ID -> dataURL
const photoLoading = new Set();  // 取得中の日付

const PORTIONS = [[2, '×2'], [1.5, '×1.5'], [1, '×1'], [0.75, '×3/4'], [2 / 3, '×2/3'], [0.5, '×1/2'], [1 / 3, '×1/3'], [0.25, '×1/4']];
let sheetQty = 1;
function qLabel(q) {
  const f = PORTIONS.find(x => Math.abs(x[0] - q) < 0.001);
  return f ? f[1] : '×' + r1(q);
}
function itemName(it) { return it.n + ((it.q && Math.abs(it.q - 1) > 0.001) ? ' ' + qLabel(it.q) : ''); }

const $ = (id) => document.getElementById(id);
const WD = ['日', '月', '火', '水', '木', '金', '土'];

/* ========== 日付ユーティリティ ========== */
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseKey(s) { const a = s.split('-'); return new Date(+a[0], +a[1] - 1, +a[2]); }
function todayKey() { return keyOf(new Date()); }
function fmtMD(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }
function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function r1(n) { return Math.round(n * 10) / 10; }
// 体重・体脂肪率・筋肉量の表示（56.90 のように必ず小数第2位まで）
function b2(v) { return (v == null || v === '' || !isFinite(+v)) ? '—' : (+v).toFixed(2); }

// 食品名から元の食品を探す（「白米 100g ×1/2」のような分量つきにも対応）
let FOOD_BY_NAME = null;
function foodByName(name) {
  if (!FOOD_BY_NAME) {
    FOOD_BY_NAME = {};
    Object.keys(FOODS).forEach(k => { FOOD_BY_NAME[FOODS[k].n] = FOODS[k]; });
  }
  if (!name) return null;
  if (FOOD_BY_NAME[name]) return FOOD_BY_NAME[name];
  const m = name.match(/^(.*?)\s*×\s*\S+$/);
  return m ? (FOOD_BY_NAME[m[1]] || null) : null;
}
// 1項目を今の形に整える。脂質・炭水化物が無い古い記録はプリセットから補う
function normItem(it) {
  if (it.bk === undefined) { it.bk = +it.k || 0; it.bp = +it.p || 0; it.q = 1; }
  if (it.bf === undefined || it.bc === undefined) {
    let bf = +it.f, bc = +it.c;
    if (!isFinite(bf) || !isFinite(bc) || (bf === 0 && bc === 0)) {
      const src = foodByName(it.n);
      if (src && src.k) {
        const scale = (+it.bk || 0) / src.k;
        if (scale > 0.05 && scale < 10) { bf = (src.f || 0) * scale; bc = (src.c || 0) * scale; }
      }
    }
    it.bf = isFinite(bf) ? bf : 0;
    it.bc = isFinite(bc) ? bc : 0;
  }
  const q = +it.q || 1;
  if (!isFinite(+it.f)) it.f = it.bf * q;
  if (!isFinite(+it.c)) it.c = it.bc * q;
  if (!isFinite(+it.k)) it.k = (+it.bk || 0) * q;
  if (!isFinite(+it.p)) it.p = (+it.bp || 0) * q;
  return it;
}
function normDay(d) {
  if (!d) return d;
  if (!Array.isArray(d.items)) d.items = [];
  if (!Array.isArray(d.photos)) d.photos = [];
  if (typeof d.lunchNote !== 'string') d.lunchNote = '';
  if (!d.training || typeof d.training !== 'object') d.training = { upper: false, lower: false };
  d.items.forEach(normItem);
  return d;
}

function day(k) {
  if (!state.days[k]) {
    state.days[k] = { date: k, items: [], photos: [], lunchNote: '', weight: null, fat: null, muscle: null, training: { upper: false, lower: false } };
  }
  return normDay(state.days[k]);
}

/* ========== 保存 ========== */
function saveLocal() {
  try { localStorage.setItem(LS_DATA, JSON.stringify(state)); }
  catch (e) { toast('端末の保存容量がいっぱいです'); }
}
function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_DATA);
    if (!raw) return;
    const o = JSON.parse(raw);
    if (o.days) { state.days = o.days; Object.keys(state.days).forEach(k => normDay(state.days[k])); }
    if (o.custom) state.custom = o.custom;
    if (o.mysets) state.mysets = o.mysets;
  } catch (e) { /* 壊れていたら無視 */ }
}
async function saveDay(k) {
  saveLocal();
  const d = state.days[k];
  if (!d) return;
  if (!fb) { pendingDays.add(k); return; }
  try {
    await fb.setDoc(fb.doc(fb.db, 'users', fb.uid, 'days', k), {
      date: d.date, items: d.items, photos: d.photos,
      lunchNote: d.lunchNote, weight: d.weight, fat: d.fat, muscle: d.muscle,
      training: d.training || { upper: false, lower: false },
      updatedAt: Date.now()
    });
    pendingDays.delete(k);
  } catch (e) { pendingDays.add(k); toast('保存できませんでした'); }
}
async function saveCustom() {
  saveLocal();
  if (!fb) { pendingCustom = true; return; }
  try {
    await fb.setDoc(fb.doc(fb.db, 'users', fb.uid, 'config', 'custom'), { list: state.custom });
    pendingCustom = false;
  } catch (e) { pendingCustom = true; }
}
async function saveMysets() {
  saveLocal();
  if (!fb) { pendingMysets = true; return; }
  try {
    await fb.setDoc(fb.doc(fb.db, 'users', fb.uid, 'config', 'mysets'), { list: state.mysets });
    pendingMysets = false;
  } catch (e) { pendingMysets = true; toast('セットを保存できませんでした'); }
}
let noteTimer = null;
function saveDayDebounced(k) {
  saveLocal();
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => saveDay(k), 700);
}

/* ========== 集計 ========== */
function totals(d) {
  let k = 0, p = 0, f = 0, c = 0;
  if (d) for (const it of d.items) {
    k += (+it.k || 0); p += (+it.p || 0); f += (+it.f || 0); c += (+it.c || 0);
  }
  return { k, p, f, c };
}
function slotTotals(d, slot) {
  let k = 0, p = 0, f = 0, c = 0;
  if (d) for (const it of d.items) if (it.slot === slot) {
    k += (+it.k || 0); p += (+it.p || 0); f += (+it.f || 0); c += (+it.c || 0);
  }
  return { k, p, f, c };
}
function rangeTotals(from, to) {
  let k = 0, p = 0, f = 0, c = 0, n = 0;
  const cur2 = new Date(from.getTime());
  while (cur2 <= to) {
    const d = state.days[keyOf(cur2)];
    if (d && d.items && d.items.length) {
      const t = totals(d); k += t.k; p += t.p; f += t.f; c += t.c; n++;
    }
    cur2.setDate(cur2.getDate() + 1);
  }
  return { k, p, f, c, n };
}
// 「123kcal P12.3 F4.5 C20.1」の1行表示
function macroLine(t) {
  const n = v => (+v || 0);
  return `<span class="kc">${Math.round(n(t.k))}kcal</span> <span class="p">P${r1(n(t.p))}</span> ` +
         `<span class="f">F${r1(n(t.f))}</span> <span class="c">C${r1(n(t.c))}</span>`;
}
/* ---------- 表示する期間 ---------- */
const PERIODS = [
  { id: 'all',   name: '全体' },
  { id: 'month', name: '今の月' },
  { id: '3m',    name: '3か月' },
  { id: 'range', name: '期間を指定' }
];
let period = { mode: 'all', from: '', to: '' };

function periodKeys() {
  const all = recordedKeys();
  if (period.mode === 'month') {
    const ym = cur.slice(0, 7);
    return all.filter(k => k.slice(0, 7) === ym);
  }
  if (period.mode === '3m') {
    const d = parseKey(cur);
    const from = keyOf(new Date(d.getFullYear(), d.getMonth() - 2, 1));
    const to = keyOf(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    return all.filter(k => k >= from && k <= to);
  }
  if (period.mode === 'range') {
    const f = period.from, t = period.to;
    return all.filter(k => (!f || k.slice(0, 7) >= f) && (!t || k.slice(0, 7) <= t));
  }
  return all;
}
function renderPeriod() {
  const host = $('periodBtns');
  if (!host) return;
  host.innerHTML = '';
  PERIODS.forEach(pd => {
    host.appendChild(chip(pd.name, '', period.mode === pd.id ? 'key' : '', () => {
      period.mode = pd.id;
      if (pd.id === 'range' && !period.from) {
        const ks = recordedKeys();
        period.from = ks.length ? ks[0].slice(0, 7) : cur.slice(0, 7);
        period.to = cur.slice(0, 7);
      }
      renderSummary();
    }));
  });
  $('rangeRow').hidden = period.mode !== 'range';
  $('pFrom').value = period.from || '';
  $('pTo').value = period.to || '';

  const ks = periodKeys();
  const label = { all: '全体', month: '今の月', '3m': '直近3か月', range: '指定した期間' }[period.mode];
  $('periodNote').textContent = ks.length
    ? `${label}：${ks[0].replace(/-/g, '/')} 〜 ${ks[ks.length - 1].replace(/-/g, '/')}（${ks.length}日）`
    : `${label}：記録がありません`;
}

function recordedKeys() {
  return Object.keys(state.days).filter(k => {
    const d = state.days[k];
    return d && ((d.items && d.items.length) || d.weight != null || d.fat != null || d.muscle != null ||
      (d.photos && d.photos.length) || (d.training && (d.training.upper || d.training.lower)));
  }).sort();
}

/* ========== 描画 ========== */
function render() {
  const d = parseKey(cur);
  $('dmain').textContent = `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）` + (cur === todayKey() ? ' 今日' : '');
  $('dpick').value = cur;

  const dd = state.days[cur];
  const t = totals(dd);
  $('dayK').innerHTML = Math.round(t.k) + '<small>kcal</small>';
  $('dayP').innerHTML = r1(t.p) + '<small>g</small>';
  $('barK').style.width = Math.min(100, t.k / GOAL.kcal * 100) + '%';
  $('barP').style.width = Math.min(100, t.p / GOAL.protein * 100) + '%';
  $('dayF').textContent = r1(t.f);
  $('dayC').textContent = r1(t.c);

  renderDaySets();
  renderSlots();
  renderTraining();
  ensureSaveUI();
  renderDaySummary();

  const w = $('wIn'), f = $('fIn'), mu = $('mIn');
  if (document.activeElement !== w) w.value = (dd && dd.weight != null) ? dd.weight : '';
  if (document.activeElement !== f) f.value = (dd && dd.fat != null) ? dd.fat : '';
  if (document.activeElement !== mu) mu.value = (dd && dd.muscle != null) ? dd.muscle : '';

  renderSummary();
  ensurePhotos(cur);
}

function chip(label, sub, cls, fn) {
  const b = document.createElement('button');
  b.className = 'chip' + (cls ? ' ' + cls : '');
  const t = document.createElement('b'); t.textContent = label; b.appendChild(t);
  if (sub) { const s = document.createElement('span'); s.textContent = sub; b.appendChild(s); }
  b.addEventListener('click', fn);
  return b;
}
// セットの中身は 'キー' か ['キー', 個数] のどちらでもよい
function specOf(x) { return Array.isArray(x) ? { id: x[0], q: x[1] } : { id: x, q: 1 }; }
function sumOf(list) {
  let k = 0, p = 0, ft = 0, cb = 0;
  list.forEach(x => {
    const sp = specOf(x), f = FOODS[sp.id];
    if (f) { k += f.k * sp.q; p += f.p * sp.q; ft += (f.f || 0) * sp.q; cb += (f.c || 0) * sp.q; }
  });
  return `${Math.round(k)}kcal P${r1(p)} F${r1(ft)} C${r1(cb)}`;
}

/* ---------- 1日分のセット ---------- */
function daySetTotals(ds) {
  let k = 0, p = 0, f = 0, c = 0;
  Object.keys(ds.slots).forEach(slotId => ds.slots[slotId].forEach(x => {
    const sp = specOf(x), o = FOODS[sp.id];
    if (o) { k += o.k * sp.q; p += o.p * sp.q; f += (o.f || 0) * sp.q; c += (o.c || 0) * sp.q; }
  }));
  return { k, p, f, c };
}
function renderDaySets() {
  const host = $('daySets');
  if (!host) return;
  host.innerHTML = '';
  DAY_SETS.forEach(ds => {
    const t = daySetTotals(ds);
    host.appendChild(chip(ds.name,
      `${Math.round(t.k)}kcal P${r1(t.p)} F${r1(t.f)} C${r1(t.c)}`,
      'key', () => addDaySet(ds)));
  });
}
function addDaySet(ds) {
  const d = day(cur);
  if (d.items.length && !confirm(`この日にはすでに記録があります。「${ds.name}」を追加しますか？`)) return;
  Object.keys(ds.slots).forEach(slotId => {
    ds.slots[slotId].forEach(x => {
      const sp = specOf(x), f = FOODS[sp.id];
      if (!f) return;
      d.items.push({
        id: uid(), slot: slotId, n: f.n, q: sp.q,
        bk: f.k, bp: f.p, bf: f.f || 0, bc: f.c || 0,
        k: f.k * sp.q, p: f.p * sp.q, f: (f.f || 0) * sp.q, c: (f.c || 0) * sp.q
      });
    });
  });
  saveDay(cur); render(); toast(ds.name + ' を追加');
}

/* ---------- 記憶したセット（マイセット） ---------- */
function mysetTotals(ms) {
  let k = 0, p = 0, f = 0, c = 0;
  ms.items.forEach(it => { k += (+it.k || 0); p += (+it.p || 0); f += (+it.f || 0); c += (+it.c || 0); });
  return { k, p, f, c };
}
// いま入っているその区分の内容を、名前を付けて記憶する
function saveSlotAsMyset(slot) {
  const d = state.days[cur];
  const items = (d && d.items ? d.items : []).filter(it => it.slot === slot.id);
  if (!items.length) { toast(slot.name + 'に記録がありません'); return; }
  const name = (prompt(slot.name + 'のセット名を入力してください', '') || '').trim();
  if (!name) return;
  const body = items.map(it => ({
    n: itemName(it),
    k: +it.k || 0, p: +it.p || 0, f: +it.f || 0, c: +it.c || 0
  }));
  const exist = state.mysets.find(m => m.slot === slot.id && m.name === name);
  if (exist) {
    if (!confirm(`「${name}」はすでにあります。上書きしますか？`)) return;
    exist.items = body;
  } else {
    state.mysets.push({ id: uid(), slot: slot.id, name, items: body });
  }
  saveMysets(); renderSlots(); toast(`「${name}」を記憶しました`);
}
function addMyset(ms) {
  const d = day(cur);
  ms.items.forEach(x => {
    d.items.push({
      id: uid(), slot: ms.slot, n: x.n, q: 1,
      bk: +x.k || 0, bp: +x.p || 0, bf: +x.f || 0, bc: +x.c || 0,
      k: +x.k || 0, p: +x.p || 0, f: +x.f || 0, c: +x.c || 0
    });
  });
  saveDay(cur); render(); toast(ms.name + ' を追加');
}
function deleteMyset(ms) {
  if (!confirm(`記憶した「${ms.name}」を削除しますか？`)) return;
  state.mysets = state.mysets.filter(m => m.id !== ms.id);
  saveMysets(); renderSlots(); toast('削除しました');
}
// 長押し（スマホ）と右クリック（PC）で削除
function onLongPress(el, fn) {
  let t = null;
  const start = () => { clearTimeout(t); t = setTimeout(fn, 650); };
  const stop = () => clearTimeout(t);
  el.addEventListener('touchstart', start, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(e => el.addEventListener(e, stop));
  el.addEventListener('mousedown', start);
  ['mouseup', 'mouseleave'].forEach(e => el.addEventListener(e, stop));
  el.addEventListener('contextmenu', e => { e.preventDefault(); stop(); fn(); });
}

function renderSlots() {
  const host = $('slots');
  host.innerHTML = '';
  const dd = state.days[cur];

  for (const slot of SLOTS) {
    const card = document.createElement('div');
    card.className = 'slot';

    const head = document.createElement('div');
    head.className = 'slothead';
    const st = slotTotals(dd, slot.id);
    head.innerHTML = `<div class="sname">${slot.name}</div><div class="ssum imac">${macroLine(st)}</div>`;
    card.appendChild(head);

    // 写真
    const photos = (dd && dd.photos ? dd.photos : []).filter(p => p.slot === slot.id);
    const pending = [...uploading.values()].filter(u => u.slot === slot.id);
    if (photos.length || pending.length) {
      const strip = document.createElement('div');
      strip.className = 'photos';
      photos.forEach(p => {
        const box = document.createElement('div'); box.className = 'ph';
        const src = photoSrc(p);
        const img = document.createElement('img'); img.alt = '食事の写真'; img.loading = 'lazy';
        if (src) { img.src = src; img.addEventListener('click', () => openViewer(src)); }
        else { box.classList.add('up'); }
        const del = document.createElement('button'); del.textContent = '×'; del.setAttribute('aria-label', '写真を削除');
        del.addEventListener('click', () => removePhoto(p.id));
        box.appendChild(img); box.appendChild(del);
        if (!src) { const s2 = document.createElement('div'); s2.className = 'spin'; s2.textContent = '読み込み中'; box.appendChild(s2); }
        strip.appendChild(box);
      });
      pending.forEach(() => {
        const box = document.createElement('div'); box.className = 'ph up';
        box.innerHTML = '<img alt=""><div class="spin">送信中</div>';
        strip.appendChild(box);
      });
      card.appendChild(strip);
    }

    // 昼食のメモ
    if (slot.id === 'lunch') {
      const ta = document.createElement('textarea');
      ta.className = 'memo';
      ta.placeholder = '食べたもののメモ（例：鮭の塩焼き、ひじき煮、味噌汁、ごはん少なめ）';
      ta.value = dd ? (dd.lunchNote || '') : '';
      ta.addEventListener('input', e => { day(cur).lunchNote = e.target.value; saveDayDebounced(cur); });
      ta.addEventListener('blur', () => saveDay(cur));
      card.appendChild(ta);
    }

    // 項目
    const items = (dd && dd.items ? dd.items : []).filter(it => it.slot === slot.id);
    if (!items.length) {
      const e = document.createElement('div');
      e.className = 'slotempty'; e.textContent = '記録なし';
      card.appendChild(e);
    } else {
      items.forEach(it => {
        const row = document.createElement('div'); row.className = 'row';
        const n = document.createElement('div'); n.className = 'iname';
        n.textContent = itemName(it);
        const mac = document.createElement('div'); mac.className = 'imac';
        mac.innerHTML = macroLine(it);
        [n, mac].forEach(el => {
          el.style.cursor = 'pointer';
          el.title = 'タップで分量を変更';
          el.addEventListener('click', () => openQtySheet(it));
        });
        const b = document.createElement('button'); b.className = 'del'; b.textContent = '×'; b.setAttribute('aria-label', '削除');
        b.addEventListener('click', () => { removeItem(it.id); });
        row.append(n, mac, b);
        card.appendChild(row);
      });
    }

    // 操作
    const act = document.createElement('div'); act.className = 'slotact';
    SETS.filter(s => s.slot === slot.id).forEach(s => {
      act.appendChild(chip(s.name, sumOf(s.items), 'key', () => addMany(s.items, slot.id, s.name)));  // セットは×1で追加（各項目は後から調整できる）
    });
    if (slot.id === 'dinner') {
      DINNERS.forEach(s => act.appendChild(chip(s.name, sumOf(s.items), 'key', () => addMany(s.items, slot.id, s.name))));
    }
    state.mysets.filter(ms => ms.slot === slot.id).forEach(ms => {
      const t = mysetTotals(ms);
      const b = chip('★ ' + ms.name,
        `${Math.round(t.k)}kcal P${r1(t.p)} F${r1(t.f)} C${r1(t.c)}`,
        'key', () => addMyset(ms));
      b.title = '長押しで削除';
      onLongPress(b, () => deleteMyset(ms));
      act.appendChild(b);
    });
    act.appendChild(chip('＋ 追加', '', 'add', () => openSheet(slot)));
    act.appendChild(chip('📷 写真', '', 'add', () => pickPhoto(slot.id)));
    act.appendChild(chip('★ 記憶', '', 'add', () => saveSlotAsMyset(slot)));
    card.appendChild(act);

    host.appendChild(card);
  }
}

function trainLabel(d) {
  if (!d || !d.training) return '';
  const t = d.training;
  return (t.upper ? '上' : '') + (t.lower ? '下' : '');
}
function trainCount(from, to) {
  let up = 0, low = 0, days = 0;
  const c = new Date(from.getTime());
  while (c <= to) {
    const d = state.days[keyOf(c)];
    if (d && d.training && (d.training.upper || d.training.lower)) {
      days++;
      if (d.training.upper) up++;
      if (d.training.lower) low++;
    }
    c.setDate(c.getDate() + 1);
  }
  return { up, low, days };
}
function ensureTrainBox() {
  let box = document.getElementById('trainBox');
  if (box) return box;
  const h = document.createElement('h2');
  h.textContent = 'トレーニング';
  box = document.createElement('div');
  box.id = 'trainBox';
  box.className = 'sum';
  box.innerHTML =
    '<div style="display:flex;gap:20px">' +
    '<label class="opt" style="margin:0;font-size:15px;color:var(--text)"><input type="checkbox" id="tUpper">上半身</label>' +
    '<label class="opt" style="margin:0;font-size:15px;color:var(--text)"><input type="checkbox" id="tLower">下半身</label>' +
    '</div>';
  const slots = $('slots');
  slots.insertAdjacentElement('afterend', box);
  box.insertAdjacentElement('beforebegin', h);
  $('tUpper').addEventListener('change', e => setTraining('upper', e.target.checked));
  $('tLower').addEventListener('change', e => setTraining('lower', e.target.checked));
  return box;
}
function setTraining(key, val) {
  day(cur).training[key] = val;
  saveDay(cur);
  renderSummary();
}
function renderTraining() {
  ensureTrainBox();
  const d = state.days[cur];
  $('tUpper').checked = !!(d && d.training && d.training.upper);
  $('tLower').checked = !!(d && d.training && d.training.lower);
}

/* ---------- 保存ボタンと当日のまとめ ---------- */
function ensureSaveUI() {
  if (document.getElementById('saveBtn')) return;
  const anchor = $('wIn').closest('.bodyrow');
  const btn = document.createElement('button');
  btn.id = 'saveBtn';
  btn.className = 'btn';
  btn.textContent = '保存';
  btn.style.marginTop = '12px';
  const box = document.createElement('div');
  box.id = 'daySummary';
  box.className = 'sum';
  box.style.marginTop = '12px';
  box.hidden = true;
  anchor.insertAdjacentElement('afterend', box);
  box.insertAdjacentElement('beforebegin', btn);
  btn.addEventListener('click', async () => {
    await saveDay(cur);
    box.hidden = false;
    renderDaySummary();
    toast('保存しました');
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

function renderDaySummary() {
  const box = document.getElementById('daySummary');
  if (!box || box.hidden) return;
  const d = state.days[cur];
  box.innerHTML = '';

  const dt = parseKey(cur);
  const head = document.createElement('div');
  head.className = 'st';
  head.textContent = `${dt.getMonth() + 1}月${dt.getDate()}日（${WD[dt.getDay()]}）の記録`;
  box.appendChild(head);

  let any = false;
  for (const slot of SLOTS) {
    const items = (d && d.items ? d.items : []).filter(it => it.slot === slot.id);
    const note = (slot.id === 'lunch' && d && d.lunchNote) ? d.lunchNote : '';
    if (!items.length && !note) continue;
    any = true;
    const st = slotTotals(d, slot.id);

    const h = document.createElement('div');
    h.className = 'row';
    h.style.borderBottom = '1px solid var(--line)';
    h.innerHTML = `<div class="n" style="font-weight:700">${slot.name}</div>` +
      `<div class="imac" style="flex:0 0 auto">${macroLine(st)}</div>`;
    h.style.padding = '8px 0';
    box.appendChild(h);

    if (note) {
      const nn = document.createElement('div');
      nn.style.cssText = 'font-size:13px;color:var(--muted);padding:6px 0 4px;white-space:pre-wrap';
      nn.textContent = note;
      box.appendChild(nn);
    }
    items.forEach(it => {
      const r = document.createElement('div');
      r.className = 'row';
      r.style.cssText = 'padding:6px 0;border-bottom:none';
      r.innerHTML = '<div class="n"></div>' +
        `<div class="imac" style="flex:0 0 auto">${macroLine(it)}</div>`;
      r.querySelector('.n').textContent = itemName(it);
      box.appendChild(r);
    });
  }

  if (!any) {
    const e = document.createElement('div');
    e.style.cssText = 'font-size:13px;color:var(--muted);padding:6px 0';
    e.textContent = 'この日の記録はまだありません。';
    box.appendChild(e);
    return;
  }

  const t = totals(d);
  const tot = document.createElement('div');
  tot.className = 'row';
  tot.style.cssText = 'padding:10px 0 0;border-top:1px solid var(--line);border-bottom:none;margin-top:6px';
  tot.innerHTML = '<div class="n" style="font-weight:700">合計</div>' +
    `<div class="imac" style="flex:0 0 auto;font-weight:700;font-size:12.5px">${macroLine(t)}</div>`;
  box.appendChild(tot);

  // PFCバランス（カロリー比）
  const kcalP = t.p * 4, kcalF = t.f * 9, kcalC = t.c * 4;
  const sum = kcalP + kcalF + kcalC;
  if (sum > 0) {
    const pf = document.createElement('div');
    pf.className = 'note';
    pf.textContent = `PFCバランス　P ${Math.round(kcalP / sum * 100)}％ ／ F ${Math.round(kcalF / sum * 100)}％ ／ C ${Math.round(kcalC / sum * 100)}％`;
    box.appendChild(pf);
  }

  const extra = [];
  if (d && d.weight != null) extra.push(`体重 ${b2(d.weight)}kg`);
  if (d && d.fat != null) extra.push(`体脂肪率 ${b2(d.fat)}%`);
  if (d && d.muscle != null) extra.push(`筋肉量 ${b2(d.muscle)}kg`);
  const tl = trainLabel(d);
  if (tl) extra.push('トレーニング ' + (tl === '上下' ? '上半身・下半身' : tl === '上' ? '上半身' : '下半身'));
  if (extra.length) {
    const ex = document.createElement('div');
    ex.className = 'note';
    ex.textContent = extra.join(' ／ ');
    box.appendChild(ex);
  }
}

function renderSummary() {
  const d = parseKey(cur);
  const ws = weekStart(d), we = new Date(ws.getTime()); we.setDate(we.getDate() + 6);
  const w = rangeTotals(ws, we);
  $('wRange').textContent = fmtMD(ws) + ' 〜 ' + fmtMD(we);
  $('wK').innerHTML = Math.round(w.k) + '<small>kcal</small>';
  $('wP').innerHTML = Math.round(w.p) + '<small>g</small>';
  $('wKa').innerHTML = (w.n ? Math.round(w.k / w.n) : 0) + '<small>kcal</small>';
  $('wPa').innerHTML = (w.n ? Math.round(w.p / w.n) : 0) + '<small>g</small>';
  $('wF').innerHTML = Math.round(w.f) + '<small>g</small>';
  $('wC').innerHTML = Math.round(w.c) + '<small>g</small>';
  $('wFa').innerHTML = (w.n ? Math.round(w.f / w.n) : 0) + '<small>g</small>';
  $('wCa').innerHTML = (w.n ? Math.round(w.c / w.n) : 0) + '<small>g</small>';
  const wt = trainCount(ws, we);
  $('wDays').textContent = `記録 ${w.n} 日 ／ トレーニング ${wt.days} 日（上半身 ${wt.up}・下半身 ${wt.low}）`;

  const ms = new Date(d.getFullYear(), d.getMonth(), 1);
  const me = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const m = rangeTotals(ms, me);
  $('mRange').textContent = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
  $('mK').innerHTML = Math.round(m.k) + '<small>kcal</small>';
  $('mP').innerHTML = Math.round(m.p) + '<small>g</small>';
  $('mKa').innerHTML = (m.n ? Math.round(m.k / m.n) : 0) + '<small>kcal</small>';
  $('mPa').innerHTML = (m.n ? Math.round(m.p / m.n) : 0) + '<small>g</small>';
  $('mF').innerHTML = Math.round(m.f) + '<small>g</small>';
  $('mC').innerHTML = Math.round(m.c) + '<small>g</small>';
  $('mFa').innerHTML = (m.n ? Math.round(m.f / m.n) : 0) + '<small>g</small>';
  $('mCa').innerHTML = (m.n ? Math.round(m.c / m.n) : 0) + '<small>g</small>';
  const mt = trainCount(ms, me);
  $('mDays').textContent = `記録 ${m.n} 日 ／ トレーニング ${mt.days} 日（上半身 ${mt.up}・下半身 ${mt.low}）`;

  renderCalendar();
  renderMonthly();
  renderPeriod();
  renderHistory();
  renderChart();
}

/* ---------- カレンダー ---------- */
function renderCalendar() {
  const grid = $('calGrid');
  if (!grid) return;
  const base = parseKey(cur);
  const y = base.getFullYear(), mo = base.getMonth() + 1;
  $('calTitle').textContent = `${y}年${mo}月`;

  const lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;   // 月曜はじまり
  const last = new Date(y, mo, 0).getDate();
  grid.innerHTML = '';
  for (let i = 0; i < lead; i++) {
    const e = document.createElement('div'); e.className = 'cal empty'; grid.appendChild(e);
  }

  let sk = 0, sp = 0, sn = 0;
  for (let dn = 1; dn <= last; dn++) {
    const key = `${y}-${pad(mo)}-${pad(dn)}`;
    const d = state.days[key];
    const has = !!(d && d.items && d.items.length);
    const t = totals(d);
    if (has) { sk += t.k; sp += t.p; sn++; }

    const wd = new Date(y, mo - 1, dn).getDay();
    const cell = document.createElement('div');
    cell.className = 'cal' + (has ? '' : ' none') +
      (key === todayKey() ? ' today' : '') +
      (wd === 6 ? ' sat' : wd === 0 ? ' sun' : '');
    cell.innerHTML = `<div class="cd">${dn}</div>` +
      (has ? `<div class="ck">${Math.round(t.k)}</div><div class="cp">P${Math.round(t.p)}</div>` : '');
    cell.addEventListener('click', () => { cur = key; render(); showPage('log'); window.scrollTo(0, 0); });
    grid.appendChild(cell);
  }

  $('calNote').textContent = sn
    ? `記録 ${sn} 日 ／ 1日平均 ${Math.round(sk / sn)}kcal・P${Math.round(sp / sn)} ／ 月合計 ${Math.round(sk)}kcal・P${Math.round(sp)}`
    : 'この月の記録はまだありません。';
}
// 月を動かす（同じ日付を保ち、無ければ月末に寄せる）
function shiftMonth(diff) {
  const d = parseKey(cur);
  const dn = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + diff, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(dn, last));
  cur = keyOf(t);
  render();
}

/* ---------- 月別の集計 ---------- */
function renderMonthly() {
  const tb = $('monthly');
  if (!tb) return;
  tb.innerHTML = '';
  const months = {};
  recordedKeys().forEach(k => {
    const ym = k.slice(0, 7);
    const m = months[ym] || (months[ym] = { k: 0, p: 0, f: 0, c: 0, n: 0, w: 0, wn: 0, tr: 0 });
    const d = state.days[k];
    if (d.items && d.items.length) { const t = totals(d); m.k += t.k; m.p += t.p; m.f += t.f; m.c += t.c; m.n++; }
    if (d.weight != null) { m.w += +d.weight; m.wn++; }
    if (d.training && (d.training.upper || d.training.lower)) m.tr++;
  });
  const keys = Object.keys(months).sort().reverse();
  if (!keys.length) {
    tb.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted)">記録がありません</td></tr>';
    return;
  }
  keys.forEach(ym => {
    const m = months[ym];
    const av = v => (m.n ? Math.round(v / m.n) : 0);
    const [yy, mm] = ym.split('-');
    const tr = document.createElement('tr');
    tr.innerHTML =
      `<td>${+yy}年${+mm}月</td>` +
      `<td>${m.n}</td>` +
      `<td class="k">${av(m.k)}</td>` +
      `<td class="p">${av(m.p)}</td>` +
      `<td class="f">${av(m.f)}</td>` +
      `<td class="c">${av(m.c)}</td>` +
      `<td>${m.wn ? b2(m.w / m.wn) : '—'}</td>` +
      `<td>${m.tr}</td>`;
    tr.addEventListener('click', () => {
      const last = new Date(+yy, +mm, 0).getDate();
      cur = `${ym}-${pad(Math.min(parseKey(cur).getDate(), last))}`;
      render(); window.scrollTo(0, 0);
    });
    tb.appendChild(tr);
  });
}

function renderHistory() {
  const tb = $('hist'); tb.innerHTML = '';
  const keys = periodKeys().reverse().slice(0, 300);
  if (!keys.length) {
    tb.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted)">記録がありません</td></tr>';
    return;
  }
  keys.forEach(k => {
    const d = state.days[k], t = totals(d), dt = parseKey(k);
    const tr = document.createElement('tr');
    tr.innerHTML =
      `<td>${fmtMD(dt)}（${WD[dt.getDay()]}）${trainLabel(d) ? ' ' + trainLabel(d) : ''}${d.photos && d.photos.length ? ' 📷' : ''}</td>` +
      `<td class="k">${Math.round(t.k)}</td>` +
      `<td class="p">${r1(t.p)}</td>` +
      `<td class="f">${r1(t.f)}</td>` +
      `<td class="c">${r1(t.c)}</td>` +
      `<td>${b2(d.weight)}</td>` +
      `<td>${b2(d.fat)}</td>` +
      `<td>${b2(d.muscle)}</td>`;
    tr.addEventListener('click', () => { cur = k; render(); showPage('log'); window.scrollTo(0, 0); });
    tb.appendChild(tr);
  });
}

function renderChart() {
  const svg = $('chart');
  const pts = periodKeys().filter(k => state.days[k].weight != null).slice(-80);
  if (pts.length < 2) {
    svg.innerHTML = '';
    $('chartNote').textContent = pts.length ? '体重の記録が2日分たまるとグラフが表示されます。' : '体重を記録するとグラフが表示されます。';
    return;
  }
  const W = 340, H = 150, PL = 8, PR = 8, PT = 12, PB = 18;
  const ws = pts.map(k => +state.days[k].weight);
  const fs = pts.map(k => state.days[k].fat == null ? null : +state.days[k].fat);
  const ms = pts.map(k => state.days[k].muscle == null ? null : +state.days[k].muscle);
  let wmin = Math.min(...ws), wmax = Math.max(...ws);
  if (wmax - wmin < 1) { wmin -= 0.5; wmax += 0.5; }
  const fv = fs.filter(v => v != null);
  let fmin = fv.length ? Math.min(...fv) : 0, fmax = fv.length ? Math.max(...fv) : 1;
  if (fmax - fmin < 1) { fmin -= 0.5; fmax += 0.5; }
  const x = i => PL + i * (W - PL - PR) / (pts.length - 1);
  const yw = v => PT + (wmax - v) / (wmax - wmin) * (H - PT - PB);
  const yf = v => PT + (fmax - v) / (fmax - fmin) * (H - PT - PB);

  let s = `<line x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}" stroke="var(--line)"/>`;
  s += `<polyline points="${ws.map((v, i) => x(i) + ',' + yw(v)).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>`;
  let seg = [];
  fs.forEach((v, i) => {
    if (v == null) {
      if (seg.length > 1) s += `<polyline points="${seg.join(' ')}" fill="none" stroke="var(--kcal)" stroke-width="1.5" stroke-dasharray="3 3"/>`;
      seg = [];
    } else seg.push(x(i) + ',' + yf(v));
  });
  if (seg.length > 1) s += `<polyline points="${seg.join(' ')}" fill="none" stroke="var(--kcal)" stroke-width="1.5" stroke-dasharray="3 3"/>`;
  const mv = ms.filter(v => v != null);
  if (mv.length > 1) {
    let mseg = [];
    const mmin0 = Math.min(...mv), mmax0 = Math.max(...mv);
    const mmin = (mmax0 - mmin0 < 1) ? mmin0 - 0.5 : mmin0, mmax = (mmax0 - mmin0 < 1) ? mmax0 + 0.5 : mmax0;
    const ym = v => PT + (mmax - v) / (mmax - mmin) * (H - PT - PB);
    ms.forEach((v, i) => {
      if (v == null) {
        if (mseg.length > 1) s += `<polyline points="${mseg.join(' ')}" fill="none" stroke="var(--prot)" stroke-width="1.5"/>`;
        mseg = [];
      } else mseg.push(x(i) + ',' + ym(v));
    });
    if (mseg.length > 1) s += `<polyline points="${mseg.join(' ')}" fill="none" stroke="var(--prot)" stroke-width="1.5"/>`;
  }
  s += `<circle cx="${x(pts.length - 1)}" cy="${yw(ws[ws.length - 1])}" r="3" fill="var(--accent)"/>`;
  s += `<text x="${PL}" y="10" fill="var(--muted)" font-size="9">${wmax.toFixed(2)}kg</text>`;
  s += `<text x="${PL}" y="${H - PB + 13}" fill="var(--muted)" font-size="9">${wmin.toFixed(2)}kg</text>`;
  svg.innerHTML = s;

  const first = ws[0], last = ws[ws.length - 1], diff = last - first;
  $('chartNote').textContent =
    `${fmtMD(parseKey(pts[0]))} ${b2(first)}kg → ${fmtMD(parseKey(pts[pts.length - 1]))} ${b2(last)}kg` +
    `（${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff).toFixed(2)}kg）`;
}

/* ========== 操作 ========== */
function addMany(list, slot, label, q) {
  const mul = q || 1;
  const d = day(cur);
  list.forEach(x => {
    const sp = specOf(x), f = FOODS[sp.id];
    if (!f) return;
    const qq = sp.q * mul;
    d.items.push({
      id: uid(), slot, n: f.n, q: qq,
      bk: f.k, bp: f.p, bf: f.f || 0, bc: f.c || 0,
      k: f.k * qq, p: f.p * qq, f: (f.f || 0) * qq, c: (f.c || 0) * qq
    });
  });
  saveDay(cur); render(); toast(label + (mul !== 1 ? ' ' + qLabel(mul) : '') + ' を追加');
}
function addOne(name, k, p, slot, q, fat, carb) {
  const mul = q || 1;
  const bf = +fat || 0, bc = +carb || 0;
  day(cur).items.push({
    id: uid(), slot, n: name, q: mul,
    bk: k, bp: p, bf, bc,
    k: k * mul, p: p * mul, f: bf * mul, c: bc * mul
  });
  saveDay(cur); render(); toast(name + (mul !== 1 ? ' ' + qLabel(mul) : '') + ' を追加');
}
// 追加済みの項目の分量を変える（食べ残して翌日に回すとき用）
function setItemQty(itemId, q) {
  const it = day(cur).items.find(x => x.id === itemId);
  if (!it) return;
  it.q = q; it.k = it.bk * q; it.p = it.bp * q;
  it.f = (it.bf || 0) * q; it.c = (it.bc || 0) * q;
  saveDay(cur); render();
}
// 分量を選ぶ小さいシート
function openQtySheet(it) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet';
  wrap.innerHTML = '<div class="sheetbg"></div><div class="sheetbody">' +
    '<div class="sheethead"><strong></strong><button class="linkbtn">閉じる</button></div>' +
    '<div class="chips" style="padding:12px"></div>' +
    '<p class="note" style="padding:0 12px 14px">元の分量：' +
    Math.round(it.bk) + 'kcal ／ P' + r1(it.bp) + ' F' + r1(it.bf || 0) + ' C' + r1(it.bc || 0) + '</p></div>';
  wrap.querySelector('strong').textContent = it.n + ' の分量';
  const close = () => wrap.remove();
  wrap.querySelector('.sheetbg').addEventListener('click', close);
  wrap.querySelector('.linkbtn').addEventListener('click', close);
  const box = wrap.querySelector('.chips');
  PORTIONS.forEach(([v, label]) => {
    const b = chip(label, `${Math.round(it.bk * v)}kcal P${r1(it.bp * v)} F${r1((it.bf || 0) * v)} C${r1((it.bc || 0) * v)}`,
      Math.abs((it.q || 1) - v) < 0.001 ? 'key' : '',
      () => { setItemQty(it.id, v); close(); });
    box.appendChild(b);
  });
  document.body.appendChild(wrap);
}
function removeItem(itemId) {
  const d = day(cur);
  d.items = d.items.filter(x => x.id !== itemId);
  saveDay(cur); render();
}

/* ========== 追加シート ========== */
let sheetSlot = null;
function ensureQtyRow() {
  if (document.getElementById('qtyRow')) return;
  const row = document.createElement('div');
  row.id = 'qtyRow';
  row.className = 'chips';
  row.style.cssText = 'padding:0 12px 10px';
  $('sheetSearch').insertAdjacentElement('afterend', row);
}
function renderQtyRow() {
  ensureQtyRow();
  const row = document.getElementById('qtyRow');
  row.innerHTML = '';
  const lab = document.createElement('span');
  lab.style.cssText = 'font-size:12px;color:var(--muted);align-self:center;margin-right:2px';
  lab.textContent = '分量';
  row.appendChild(lab);
  PORTIONS.forEach(([v, label]) => {
    row.appendChild(chip(label, '', Math.abs(sheetQty - v) < 0.001 ? 'key' : '', () => {
      sheetQty = v; renderQtyRow(); renderSheetList($('sheetSearch').value);
    }));
  });
}
function openSheet(slot) {
  sheetSlot = slot;
  sheetQty = 1;
  renderQtyRow();
  $('sheetTitle').textContent = slot.name + 'に追加';
  $('sheetSearch').value = '';
  $('cName').value = ''; $('cK').value = ''; $('cP').value = '';
  $('cF').value = ''; $('cC').value = ''; $('cSave').checked = false;
  renderSheetList('');
  $('sheet').hidden = false;
}
function closeSheet() { $('sheet').hidden = true; }
function renderSheetList(q) {
  const host = $('sheetList'); host.innerHTML = '';
  const query = q.trim().toLowerCase();
  const push = (name, k, p, fat, carb, onDel) => {
    if (query && !name.toLowerCase().includes(query)) return;
    const sub = `${Math.round(k * sheetQty)}kcal P${r1(p * sheetQty)} F${r1((fat || 0) * sheetQty)} C${r1((carb || 0) * sheetQty)}`;
    const b = chip(name, sub, '', () => {
      addOne(name, k, p, sheetSlot.id, sheetQty, fat, carb); closeSheet();
    });
    if (onDel) b.addEventListener('contextmenu', e => { e.preventDefault(); onDel(); });
    host.appendChild(b);
  };
  FOOD_ORDER.forEach(id => { const f = FOODS[id]; push(f.n, f.k, f.p, f.f, f.c); });
  state.custom.forEach((c, i) => push(c.n, c.k, c.p, c.f, c.c, () => {
    if (confirm(`「${c.n}」を登録から削除しますか？`)) {
      state.custom.splice(i, 1); saveCustom(); renderSheetList($('sheetSearch').value);
    }
  }));
}

/* ========== 写真 ========== */
function pickPhoto(slot) {
  const input = $('photoInput');
  input.dataset.slot = slot;
  input.value = '';
  input.click();
}
function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('画像を読み込めません')); };
    img.src = url;
  });
}
// 長辺と画質を落としながら、1枚あたり約700KB以下のJPEGに収める
async function compressToLimit(file) {
  const img = await loadImage(file);
  let max = 900, q = 0.62, url = '';
  for (let i = 0; i < 6; i++) {
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.width * scale));
    cv.height = Math.max(1, Math.round(img.height * scale));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    url = cv.toDataURL('image/jpeg', q);
    if (url.length < 700 * 1024) return url;
    max = Math.round(max * 0.8);
    q = Math.max(0.35, q - 0.07);
  }
  return url;
}
function photoSrc(p) { return p.url || photoCache.get(p.id) || ''; }

// 表示中の日の写真をまとめて取得（写真は days とは別のドキュメントに保存）
async function ensurePhotos(dateKey) {
  if (!fb) return;
  const d = state.days[dateKey];
  if (!d || !d.photos || !d.photos.length) return;
  const missing = d.photos.filter(p => !p.url && !photoCache.has(p.id));
  if (!missing.length || photoLoading.has(dateKey)) return;
  photoLoading.add(dateKey);
  try {
    const snap = await fb.getDocs(fb.query(
      fb.collection(fb.db, 'users', fb.uid, 'photos'),
      fb.where('date', '==', dateKey)
    ));
    snap.forEach(ds => { const v = ds.data(); if (v && v.data) photoCache.set(ds.id, v.data); });
  } catch (e) { console.error(e); }
  finally { photoLoading.delete(dateKey); renderSlots(); }
}

async function handlePhoto(file, slot) {
  const tmp = uid();
  const dateKey = cur;
  uploading.set(tmp, { slot });
  renderSlots();
  try {
    const dataUrl = await compressToLimit(file);
    if (fb) {
      await fb.setDoc(fb.doc(fb.db, 'users', fb.uid, 'photos', tmp),
        { date: dateKey, slot, data: dataUrl, createdAt: Date.now() });
      photoCache.set(tmp, dataUrl);
      day(dateKey).photos.push({ id: tmp, slot });
      await saveDay(dateKey);
    } else {
      day(dateKey).photos.push({ id: tmp, slot, url: dataUrl });
      saveDay(dateKey);
    }
    toast('写真を追加しました');
  } catch (e) {
    console.error(e);
    toast('写真を追加できませんでした');
  } finally {
    uploading.delete(tmp);
    render();
  }
}

async function removePhoto(photoId) {
  if (!confirm('この写真を削除しますか？')) return;
  const d = day(cur);
  const ph = d.photos.find(p => p.id === photoId);
  d.photos = d.photos.filter(p => p.id !== photoId);
  photoCache.delete(photoId);
  await saveDay(cur);
  render();
  if (fb && ph && !ph.url) {
    try { await fb.deleteDoc(fb.doc(fb.db, 'users', fb.uid, 'photos', photoId)); } catch (e) { /* 既に無い場合など */ }
  }
}
function openViewer(url) { $('viewerImg').src = url; $('viewer').hidden = false; }

/* ========== 表示切替・トースト ========== */
let toastTimer;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 1400);
}
function showPage(p) {
  document.querySelectorAll('section.page').forEach(s => s.classList.toggle('on', s.id === 'pg-' + p));
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.pg === p));
}

/* ========== Firebase ========== */
async function initFirebase() {
  const [{ initializeApp }, authMod, fsMod] = await Promise.all([
    import(CDN + 'firebase-app.js'),
    import(CDN + 'firebase-auth.js'),
    import(CDN + 'firebase-firestore.js')
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = authMod.getAuth(app);
  await authMod.setPersistence(auth, authMod.browserLocalPersistence);

  authMod.onAuthStateChanged(auth, user => {
    if (user) {
      $('login').hidden = true;
      $('logout').hidden = false;
      fb = {
        db: fsMod.getFirestore(app),
        uid: user.uid,
        doc: fsMod.doc, setDoc: fsMod.setDoc, deleteDoc: fsMod.deleteDoc,
        collection: fsMod.collection, query: fsMod.query, where: fsMod.where,
        orderBy: fsMod.orderBy, limit: fsMod.limit,
        getDocs: fsMod.getDocs, onSnapshot: fsMod.onSnapshot
      };
      $('syncNote').textContent = `同期中（${user.email}）`;
      flushPending();
      startSync();
    } else {
      fb = null;
      if (unsubDays) { unsubDays(); unsubDays = null; }
      if (unsubCustom) { unsubCustom(); unsubCustom = null; }
      if (unsubMysets) { unsubMysets(); unsubMysets = null; }
      if (localStorage.getItem(LS_LOCAL) === '1') {
        $('login').hidden = true;
        $('syncNote').textContent = 'この端末だけに保存しています。';
      } else {
        $('login').hidden = false;
      }
    }
  });

  $('lgBtn').addEventListener('click', async () => {
    $('lgErr').hidden = true;
    try {
      await authMod.signInWithEmailAndPassword(auth, $('lgEmail').value.trim(), $('lgPass').value);
      localStorage.removeItem(LS_LOCAL);
    } catch (e) {
      $('lgErr').textContent = 'ログインできませんでした（' + (e.code || 'error') + '）';
      $('lgErr').hidden = false;
    }
  });
  $('logout').addEventListener('click', async () => {
    if (confirm('ログアウトしますか？')) { localStorage.setItem(LS_LOCAL, '0'); await authMod.signOut(auth); location.reload(); }
  });
}
function flushPending() {
  [...pendingDays].forEach(k => saveDay(k));
  if (pendingCustom) saveCustom();
  if (pendingMysets) saveMysets();
}
function startSync() {
  const daysCol = fb.collection(fb.db, 'users', fb.uid, 'days');
  unsubDays = fb.onSnapshot(fb.query(daysCol, fb.orderBy('date', 'desc'), fb.limit(500)), snap => {
    snap.forEach(docSnap => {
      const v = docSnap.data() || {};
      state.days[docSnap.id] = {
        date: v.date || docSnap.id,
        items: Array.isArray(v.items) ? v.items : [],
        photos: Array.isArray(v.photos) ? v.photos : [],
        lunchNote: typeof v.lunchNote === 'string' ? v.lunchNote : '',
        weight: v.weight === undefined ? null : v.weight,
        fat: v.fat === undefined ? null : v.fat,
        muscle: v.muscle === undefined ? null : v.muscle,
        training: (v.training && typeof v.training === 'object') ? v.training : { upper: false, lower: false }
      };
      normDay(state.days[docSnap.id]);
    });
    saveLocal(); render();
  }, err => { console.error(err); $('syncNote').textContent = '同期エラー：この端末に保存しています。'; });

  unsubCustom = fb.onSnapshot(fb.doc(fb.db, 'users', fb.uid, 'config', 'custom'), docSnap => {
    const v = docSnap.data();
    if (v && Array.isArray(v.list)) { state.custom = v.list; saveLocal(); }
  }, () => {});

  unsubMysets = fb.onSnapshot(fb.doc(fb.db, 'users', fb.uid, 'config', 'mysets'), docSnap => {
    const v = docSnap.data();
    if (v && Array.isArray(v.list)) { state.mysets = v.list; saveLocal(); renderSlots(); }
  }, () => {});
}

/* ========== イベント ========== */
$('prev').addEventListener('click', () => { const d = parseKey(cur); d.setDate(d.getDate() - 1); cur = keyOf(d); render(); });
$('next').addEventListener('click', () => { const d = parseKey(cur); d.setDate(d.getDate() + 1); cur = keyOf(d); render(); });
$('pFrom').addEventListener('change', e => { period.from = e.target.value; renderSummary(); });
$('pTo').addEventListener('change', e => { period.to = e.target.value; renderSummary(); });
$('calPrev').addEventListener('click', () => shiftMonth(-1));
$('calNext').addEventListener('click', () => shiftMonth(1));
$('dpick').addEventListener('change', e => { if (e.target.value) { cur = e.target.value; render(); } });

$('sheetSearch').addEventListener('input', e => renderSheetList(e.target.value));
$('sheetClose').addEventListener('click', closeSheet);
$('sheetBg').addEventListener('click', closeSheet);
$('cAdd').addEventListener('click', () => {
  const n = $('cName').value.trim();
  if (!n) { toast('名前を入力してください'); return; }
  let k = parseFloat($('cK').value); if (isNaN(k)) k = 0;
  let p = parseFloat($('cP').value); if (isNaN(p)) p = 0;
  let f = parseFloat($('cF').value); if (isNaN(f)) f = 0;
  let c = parseFloat($('cC').value); if (isNaN(c)) c = 0;
  if ($('cSave').checked) { state.custom.push({ n, k, p, f, c }); saveCustom(); }
  addOne(n, k, p, sheetSlot.id, 1, f, c);
  closeSheet();
});

$('photoInput').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  if (file) handlePhoto(file, e.target.dataset.slot || 'lunch');
});
$('viewerClose').addEventListener('click', () => { $('viewer').hidden = true; $('viewerImg').src = ''; });

function bodyChange(field, el) {
  const v = el.value.trim();
  day(cur)[field] = v === '' ? null : parseFloat(v);
  saveDay(cur); renderSummary();
}
$('wIn').addEventListener('change', e => bodyChange('weight', e.target));
$('fIn').addEventListener('change', e => bodyChange('fat', e.target));
$('mIn').addEventListener('change', e => bodyChange('muscle', e.target));

document.querySelectorAll('nav.tabs button').forEach(b => {
  b.addEventListener('click', () => { showPage(b.dataset.pg); window.scrollTo(0, 0); });
});
$('lgSkip').addEventListener('click', () => {
  localStorage.setItem(LS_LOCAL, '1');
  $('login').hidden = true;
  $('syncNote').textContent = 'この端末だけに保存しています。';
});

/* ========== 起動 ========== */
loadLocal();
render();

if (isConfigured) {
  initFirebase().catch(err => {
    console.error(err);
    $('login').hidden = true;
    $('syncNote').textContent = 'Firebaseに接続できません。この端末に保存しています。';
  });
} else {
  $('login').hidden = true;
  $('syncNote').textContent = 'オフラインモード（js/firebase-config.js を設定すると同期されます）。';
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
