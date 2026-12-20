/* Словарь RAE: загрузка пользователем (локально, IndexedDB), поиск с приведением к начальной форме,
   карточка по выделенному слову, личный список «Мои слова». Файлы словаря в репозиторий не входят. */
(() => {
  'use strict';
  const A = window.__app; if (!A) return;
  const { esc, md, el, toast, speak } = A;
  const DB = 'espB1.dict', STORE = 'e';
  const norm = s => String(s).toLowerCase().normalize('NFC').replace(/[^a-záéíóúüñ\- ]/g, '').trim();
  const deacc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');

  // ---------- IndexedDB ----------
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const tx = (store, mode, fn) => db().then(d => new Promise((res, rej) => { const t = d.transaction(store, mode); const out = fn(t.objectStore(store)); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }));
  const getKey = k => db().then(d => new Promise((res) => { const r = d.transaction(STORE).objectStore(STORE).get(k); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }));
  const meta = k => db().then(d => new Promise(res => { const r = d.transaction('meta').objectStore('meta').get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }));
  async function info() { try { return await meta('info'); } catch (e) { return null; } }

  // ---------- parsing ----------
  const POS = '(?:m|f|adj|adv|tr|intr|prnl|prep|conj|interj|loc|pron|art|elem|suf|pref|com|n|expr|onomat|sust|abrev|símb|contracc|copulat|aux|impers|U)';
  const RE_SEP = /^\s*([^\^|]+?)(\d*)\s*[\^|]\s*(.*)$/;
  const RE_DOT = new RegExp('^\\s*([a-záéíóúüñ][a-záéíóúüñ \\-,]*?)(\\d*)\\.\\s*(' + POS + '\\..*)$', 'i');
  function parseLine(line) {
    let m = line.match(RE_SEP) || line.match(RE_DOT);
    if (!m) return null;
    let head = m[1].trim(), def = m[3].replace(/^[\s.]+/, '').trim();
    if (!head || !def || head.length > 60) return null;
    const keys = new Set();
    const hm = head.match(/^(.+?),\s*([a-záéíóúüñ]+)$/i); // nonagésimo, ma / azuzador, ra
    if (hm) {
      const masc = hm[1].trim(), suf = hm[2];
      keys.add(norm(masc));
      let fem;
      if (masc.endsWith('o') && suf.endsWith('a')) fem = masc.slice(0, -1) + 'a';
      else { const i = masc.lastIndexOf(suf[0]); fem = i > 0 ? masc.slice(0, i) + suf : masc + suf; }
      keys.add(norm(fem));
      head = masc + ', ' + suf;
    } else keys.add(norm(head));
    return { keys: [...keys].filter(Boolean), h: head + (m[2] ? m[2] : ''), d: def };
  }
  async function importFiles(files, onProgress) {
    const map = new Map(); let n = 0;
    for (const f of files) {
      const text = await f.text();
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const e = parseLine(lines[i]); if (!e) continue;
        for (const k of e.keys) {
          let arr = map.get(k); if (!arr) map.set(k, arr = []);
          if (!arr.some(x => x.h === e.h && x.d.slice(0, 40) === e.d.slice(0, 40))) { arr.push({ h: e.h, d: e.d }); n++; }
        }
        if (i % 20000 === 0) { onProgress && onProgress(`${f.name}: ${Math.round(100 * i / lines.length)}%`); await new Promise(r => setTimeout(r)); }
      }
    }
    if (!map.size) throw new Error('В файлах не найдено словарных статей');
    return saveMap(map, n, { files: files.map(f => f.name), source: 'files' }, onProgress);
  }
  async function saveMap(map, n, extra, onProgress) {
    onProgress && onProgress('Сохранение в браузере…');
    await tx(STORE, 'readwrite', s => s.clear());
    const entries = [...map.entries()];
    for (let i = 0; i < entries.length; i += 5000) {
      const chunk = entries.slice(i, i + 5000);
      await tx(STORE, 'readwrite', s => { chunk.forEach(([k, v]) => s.put(v, k)); });
      onProgress && onProgress(`Сохранение: ${Math.round(100 * i / entries.length)}%`);
    }
    await tx('meta', 'readwrite', s => s.put(Object.assign({ words: map.size, entries: n, date: new Date().toISOString(), files: [] }, extra), 'info'));
    IRR = null;
    return { words: map.size, entries: n };
  }

  // ---------- lemmatization ----------
  const ENDS = ['o', 'as', 'a', 'amos', 'áis', 'an', 'es', 'e', 'emos', 'éis', 'en', 'imos', 'ís', 'é', 'aste', 'ó', 'asteis', 'aron', 'í', 'iste', 'ió', 'isteis', 'ieron', 'yó', 'yeron', 'aba', 'abas', 'ábamos', 'abais', 'aban', 'ía', 'ías', 'íamos', 'íais', 'ían', 'ado', 'ada', 'ados', 'adas', 'ido', 'ida', 'idos', 'idas', 'ando', 'iendo', 'yendo', 'ara', 'iera', 'ase', 'iese'];
  const FUTE = ['é', 'ás', 'á', 'emos', 'éis', 'án', 'ía', 'ías', 'íamos', 'íais', 'ían'];
  const CL = ['selos', 'selas', 'selo', 'sela', 'melo', 'mela', 'telo', 'tela', 'noslo', 'nosla', 'los', 'las', 'les', 'nos', 'lo', 'la', 'le', 'me', 'te', 'se', 'os'];
  let IRR = null;
  function irregularIndex() {
    if (IRR) return IRR; IRR = new Map();
    const sets = (A.course() || {}).verbSets || {};
    const verbs = new Set(['ser', 'estar', 'ir', 'haber', 'tener', 'hacer', 'decir', 'poder', 'poner', 'saber', 'querer', 'venir', 'salir', 'traer', 'ver', 'dar', 'oír', 'caer', 'conducir', 'traducir', 'conocer', 'andar', 'caber', 'valer', 'jugar', 'dormir', 'morir', 'pedir', 'sentir', 'seguir', 'volver', 'oler', 'reír', 'leer', 'construir', 'elegir', 'coger', 'mantener', 'obtener', 'proponer', 'suponer', 'deshacer', 'prevenir', 'contar', 'pensar', 'empezar', 'cerrar', 'entender', 'preferir', 'encontrar', 'recordar', 'costar', 'servir', 'repetir', 'vestir', 'mover', 'llover', 'nevar', 'doler', 'despertar', 'acostar', 'sentar', 'divertir']);
    Object.values(sets).forEach(a => a.forEach(v => verbs.add(v.replace(/se$/, ''))));
    for (const v of verbs) for (const t of ['pres', 'indef', 'imperf', 'fut', 'cond', 'subj', 'imp', 'ger', 'part']) {
      try { (Conj.conj(v, t) || []).forEach(f => { if (f) { const k = norm(f).split(' ').pop(); const a = IRR.get(k) || []; if (!a.includes(v)) a.push(v); IRR.set(k, a); } }); } catch (e) { }
    }
    return IRR;
  }
  function candidates(w) {
    const out = [w];
    const add = x => { if (x && x.length > 1 && !out.includes(x)) out.push(x); };
    // enclitic pronouns: dímelo -> di, levantarse -> levantar
    for (const c of CL) if (w.length >= c.length + 2 && w.endsWith(c)) { const b = w.slice(0, -c.length); add(b); add(deacc(b)); }
    const base = out.slice();
    for (const x of base) {
      if (x.endsWith('ces')) add(x.slice(0, -3) + 'z');
      if (x.endsWith('es')) add(x.slice(0, -2));
      if (x.endsWith('s')) add(x.slice(0, -1));
      if (/as$/.test(x)) add(x.slice(0, -2) + 'o');
      if (/a$/.test(x)) add(x.slice(0, -1) + 'o');
      if (/ísim[oa]s?$/.test(x)) { const b = x.replace(/ísim[oa]s?$/, ''); if (/c$/.test(b)) add(b.slice(0, -1) + 'z'); add(b + 'o'); add(b + 'e'); add(b); if (/qu$/.test(b)) add(b.slice(0, -2) + 'co'); if (/gu$/.test(b)) add(b.slice(0, -2) + 'go'); if (/bil$/.test(b)) add(b.slice(0, -3) + 'ble'); }
      (irregularIndex().get(x) || []).forEach(add);
      for (const e of FUTE) if (x.endsWith(e)) { const inf = x.slice(0, -e.length); if (/(ar|er|ir|ír)$/.test(inf)) add(inf); }
      for (const e of ENDS) if (x.length > e.length + 1 && x.endsWith(e)) {
        let st = x.slice(0, -e.length);
        const stems = [st, st.replace(/ie(?=[^aeiou]*$)/, 'e'), st.replace(/ue(?=[^aeiou]*$)/, 'o'), st.replace(/i(?=[^aeiou]*$)/, 'e'), st.replace(/zc$/, 'c'), st.replace(/j$/, 'g'), st.replace(/qu$/, 'c'), st.replace(/gu$/, 'g'), st.replace(/c$/, 'z'), st.replace(/y$/, ''), st.replace(/u(?=[^aeiou]*$)/, 'o')];
        for (const s of stems) for (const t of ['ar', 'er', 'ir']) add(deacc(s) + t);
      }
    }
    return out;
  }
  const POSRE = new RegExp('^' + POS + '\\.', 'i');
  const tidy = arr => arr.slice().sort((a, b) => (POSRE.test(b.d) ? 1 : 0) - (POSRE.test(a.d) ? 1 : 0));
  async function lookup(word) {
    const w = norm(word).split(' ')[0]; if (!w) return null;
    const cands = candidates(w);
    const irr = new Set();
    const base = [w].concat(CL.filter(c => w.length >= c.length + 2 && w.endsWith(c)).map(c => w.slice(0, -c.length))).flatMap(x => [x, deacc(x)]);
    base.forEach(c => (irregularIndex().get(c) || []).forEach(v => irr.add(v)));
    const found = [];
    const exact = await getKey(w);
    if (exact && exact.length) found.push({ key: w, entries: tidy(exact) });
    for (const v of irr) { if (v === w) continue; const r = await getKey(v); if (r && r.length) found.push({ key: v, entries: tidy(r) }); }
    if (!found.length) {
      for (const c of cands.slice(1)) {
        const r = await getKey(c); if (!r || !r.length) continue;
        if (/(ar|er|ir|ír)$/.test(c) && !/(ar|er|ir|ír)$/.test(w) && !w.startsWith(c) && !verifyVerb(c, w)) continue;
        found.push({ key: c, entries: tidy(r) }); break;
      }
    }
    return { word: w, found: found.slice(0, 3) };
  }
  function verifyVerb(inf, form) {
    try {
      for (const t of ['pres', 'indef', 'imperf', 'fut', 'cond', 'subj', 'imp', 'ger', 'part', 'perf']) {
        const fs = Conj.conj(inf, t) || [];
        if (fs.some(f => f && norm(f).split(' ').pop() === form)) return true;
      }
    } catch (e) { }
    return false;
  }

  // ---------- course vocab index (ru translations) ----------
  let VOC = null;
  async function vocIndex() {
    if (VOC) return VOC; VOC = new Map();
    const units = (A.course() || { units: [] }).units.filter(u => u.kind === 'vocab');
    await Promise.all(units.map(async u => {
      try { const d = await A.unitData(u.id); d.words.forEach(w => { const keys = [w.es].concat(w.alt || []).map(k => norm(k.replace(/^(el|la|los|las)\s+/i, ''))); keys.forEach(k => { if (!VOC.has(k)) VOC.set(k, { ru: w.ru, es: w.es, src: u.title, exs: w.exs || (w.ex ? [w.ex] : []) }); }); }); } catch (e) { }
    }));
    (A.verbs() || []).forEach(x => { const k = norm(x.v.replace(/se$/, '')); if (!VOC.has(k)) VOC.set(k, { ru: x.ru, es: x.v, src: 'частотные глаголы' }); });
    (A.S().myWords || []).filter(w => w.ru).forEach(w => VOC.set(norm(w.es.replace(/^(el|la|los|las)\s+/i, '')), { ru: w.ru, es: w.es, src: 'Мои слова', exs: w.ex ? [w.ex] : [] }));
    return VOC;
  }
  async function findRu(w0, res) {
    const voc = await vocIndex();
    const keys = [w0].concat((res && res.found || []).map(f => f.key)).concat(candidates(w0).slice(0, 40));
    for (const k of keys) { const v = voc.get(k); if (v) return v; }
    for (const f of (res && res.found) || []) { const e = f.entries.find(x => x.ru); if (e) return { ru: e.ru, es: f.key, src: 'словарь' }; }
    return null;
  }

  // ---------- rendering ----------
  function fmtDef(d) {
    const parts = d.split(/\s{1,2}(?=\d{1,2}\.\s)/);
    return parts.map(p => `<div style="margin:3px 0">${esc(p.trim())}</div>`).join('');
  }
  const shortDef = d => { const parts = d.split(/\s{1,2}(?=\d{1,2}\.\s)/).map(x => x.trim()).filter(Boolean); let out = parts.slice(0, 2).join(' '); return out.length > 260 ? out.slice(0, 260) + '…' : out; };
  // толкование для «Моих слов»: первые 2 значения, без длинного хвоста
  const defForMy = d => { const parts = d.split(/\s{1,2}(?=\d{1,2}\.\s)/).map(x => x.trim()).filter(Boolean); let out = parts.slice(0, 2).join(' '); return out.length > 300 ? out.slice(0, 300).replace(/\s\S*$/, '') + '…' : out; };
  async function renderLookup(box, word) {
    const has = await info();
    box.innerHTML = '<div class="small mute">Поиск…</div>';
    const res = has ? await lookup(word) : { word: norm(word), found: [] };
    const w0 = res.word;
    const ru = await findRu(w0, res);
    const head = res.found[0] ? res.found[0].key : (ru ? norm(ru.es.replace(/^(el|la|los|las)\s+/i, '')) : w0);
    const ruHtml = ru ? `<div class="fb ok" style="color:var(--ink)"><b>${esc(ru.ru)}</b> <span class="small mute">· ${esc(ru.es)} · ${esc(ru.src)}</span>${(ru.exs || []).slice(0, 3).map(x => `<div class="small mute">${esc(x)}</div>`).join('')}</div>` : `<div class="small mute" style="margin:6px 0">Русского перевода в материалах курса нет — нажмите «Перевести».</div>`;
    let html = `<div><div class="big">${esc(head)} ${A.spk(head)}</div>${head !== w0 ? `<div class="small mute">форма: ${esc(w0)}</div>` : ''}</div>`;
    const raeFound = res.found.length > 0;
    const raeDef = raeFound ? defForMy(res.found[0].entries[0].d) : '';
    if (raeFound) {
      // сначала толкование RAE, перевод — по нажатию
      html += `<button class="chip" id="showru" style="margin:8px 0">Показать перевод</button><div id="ruwrap" style="display:none">${ruHtml}</div>`;
      res.found.forEach(f => f.entries.slice(0, 4).forEach(e => { html += `<div style="border-top:1px solid var(--line);padding:8px 0;font-size:15px"><b>${esc(e.h)}</b><div>${fmtDef(e.d.length > 1500 ? e.d.slice(0, 1500) + '…' : e.d)}</div></div>`; }));
    } else {
      html += ruHtml;
      if (!has) html += `<div class="small mute">Толковый словарь RAE не загружен (Настройки → Словарь RAE).</div>`;
      else html += `<div class="small mute">В словаре RAE не найдено.</div>`;
    }
    html += `<div class="row" style="margin-top:8px"><a class="chip" style="border:1px solid var(--line);text-decoration:none;color:inherit" target="_blank" rel="noopener" href="https://translate.google.com/?sl=es&tl=ru&text=${encodeURIComponent(head)}&op=translate">Перевести ↗</a><button class="chip" id="addmy">+ В мои слова</button></div>
      <div id="addform" style="display:none;margin-top:8px"><input type="text" id="myes" value="${esc(ru ? ru.es : head)}" placeholder="слово (с артиклем)"><input type="text" id="myru" style="margin-top:6px" value="${esc(ru ? ru.ru : '')}" placeholder="перевод на русский (необязательно, если есть толкование)"><input type="text" id="myex" style="margin-top:6px" value="${esc(ru && ru.exs && ru.exs[0] ? ru.exs[0] : '')}" placeholder="пример (необязательно)"><textarea id="mydef" rows="3" style="margin-top:6px;width:100%;box-sizing:border-box" placeholder="толкование RAE (необязательно)">${esc(raeDef)}</textarea><div class="small" id="myerr" style="color:var(--bad);min-height:18px"></div><button class="pri" id="mysave">Сохранить</button></div>`;
    box.innerHTML = html;
    const sr = box.querySelector('#showru'); if (sr) sr.onclick = () => { box.querySelector('#ruwrap').style.display = ''; sr.remove(); };
    box.querySelector('#addmy').onclick = () => { box.querySelector('#addform').style.display = ''; box.querySelector('#myru').focus(); };
    box.querySelector('#myru').oninput = () => box.querySelector('#myerr').textContent = '';
    box.querySelector('#mysave').onclick = () => {
      const es = box.querySelector('#myes').value.trim(), r = box.querySelector('#myru').value.trim(), ex = box.querySelector('#myex').value.trim(), def = box.querySelector('#mydef').value.trim();
      if (!es || (!r && !def)) { box.querySelector('#myerr').textContent = es ? 'Нужен перевод или толкование' : 'Заполните слово'; return; }
      A.addMyWord({ es, ru: r, ex, def });
      if (r) VOC && VOC.set(norm(es.replace(/^(el|la|los|las)\s+/i, '')), { ru: r, es, src: 'Мои слова', exs: ex ? [ex] : [] });
      toast('Добавлено в «Мои слова»'); box.querySelector('#addform').style.display = 'none';
    };
  }

  // ---------- bottom sheet ----------
  let sheet = null;
  function openSheet(word) {
    closeSheet(); closePop();
    sheet = el(`<div style="position:fixed;left:0;right:0;bottom:0;max-height:70vh;overflow:auto;background:var(--card);border-top:1px solid var(--line);border-radius:16px 16px 0 0;padding:14px 16px 24px;z-index:20;box-shadow:0 -8px 30px rgba(0,0,0,.15)"><div style="max-width:720px;margin:0 auto"><div class="row" style="justify-content:space-between"><span class="lvl">Словарь</span><button class="ghost" id="dclose" aria-label="Закрыть">✕</button></div><div id="dbox"></div></div></div>`);
    document.body.appendChild(sheet);
    sheet.querySelector('#dclose').onclick = closeSheet;
    renderLookup(sheet.querySelector('#dbox'), word);
  }
  function closeSheet() { if (sheet) sheet.remove(); sheet = null; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); closePop(); } });

  // ---------- тап по слову: сначала RAE, при удержании — русский ----------
  const TAP_SEL = '.q, .tapwords, .theory p, .theory li, .theory .ex, .theory td, .fb .exp';
  const st = document.createElement('style');
  st.textContent = `${TAP_SEL.split(', ').map(x => '#view ' + x).join(', ')}{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;cursor:pointer}
    .wpop{position:fixed;z-index:25;max-width:min(360px,92vw);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.18);font-size:15px;line-height:1.45}
    .wpop .h{font-weight:600}.wpop .m{color:var(--mute);font-size:12px;margin-top:6px}.wtap{background:var(--acc2);border-radius:4px}`;
  document.head.appendChild(st);
  let pop = null, holdT = null, mark = null;
  function closePop() { if (pop) pop.remove(); pop = null; if (mark) { try { const p = mark.parentNode; p.replaceChild(document.createTextNode(mark.textContent), mark); p.normalize(); } catch (e) { } mark = null; } }
  function wordAt(x, y) {
    let node, off;
    if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); if (!c) return null; node = c.offsetNode; off = c.offset; }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (!r) return null; node = r.startContainer; off = r.startOffset; }
    if (!node || node.nodeType !== 3) return null;
    const t = node.textContent; const re = /[a-záéíóúüñA-ZÁÉÍÓÚÜÑ]/;
    let a = off, b = off;
    while (a > 0 && re.test(t[a - 1])) a--;
    while (b < t.length && re.test(t[b])) b++;
    if (b - a < 2) return null;
    return { node, a, b, word: t.slice(a, b) };
  }
  function place(rect) {
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = Math.min(window.innerWidth - pw - 8, Math.max(8, rect.left + rect.width / 2 - pw / 2));
    let top = rect.top - ph - 8; if (top < 8) top = rect.bottom + 8;
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  async function showPop(hit, mode) {
    const rect = mark ? mark.getBoundingClientRect() : { left: 0, top: 0, width: 0, bottom: 0 };
    if (!pop) { pop = el('<div class="wpop"></div>'); document.body.appendChild(pop); }
    pop.innerHTML = '<span class="m">…</span>'; place(rect);
    const has = await info();
    const res = has ? await lookup(hit.word) : { word: norm(hit.word), found: [] };
    if (!pop) return;
    const w0 = res.word;
    const head = res.found[0] ? res.found[0].key : w0;
    const noru = !!(mark && mark.closest('[data-noru="1"]'));
    if (noru && (mode === 'ru' || !res.found.length)) { pop.innerHTML = `<div class="h">${esc(head)}</div><div class="m">Перевод — после ответа</div>`; place(rect); return; }
    let useRu = mode === 'ru' || !res.found.length;
    let html;
    if (!useRu) {
      const e = res.found[0].entries[0];
      html = `<div class="h">${esc(head)} ${A.spk(head)}</div><div>${esc(shortDef(e.d))}</div><div class="m">Удерживайте — перевод · ещё раз — полная статья</div>`;
    } else {
      const ru = await findRu(w0, res); if (!pop) return;
      html = `<div class="h">${esc(ru ? ru.es : head)} ${A.spk(head)}</div><div>${ru ? esc(ru.ru) : '<span class="m">перевода в курсе нет</span>'}</div><div class="m">${ru ? esc(ru.src) + ' · ' : ''}нажмите ещё раз — полная статья</div>`;
    }
    pop.innerHTML = html; pop.dataset.word = hit.word; place(rect);
  }
  let downAt = null, lastWord = null;
  document.addEventListener('pointerdown', e => {
    if (e.button && e.button !== 0) return;
    if (pop && pop.contains(e.target)) return;
    const host = e.target.closest(TAP_SEL);
    if (!host || !host.closest('#view') || e.target.closest('button,input,textarea,select,a,.opt,.chip,.exru,.tl')) { closePop(); return; }
    const peek = wordAt(e.clientX, e.clientY);
    if (!peek) { closePop(); return; }
    // повторный тап по тому же слову — полная статья
    if (pop && lastWord === peek.word) { const w = peek.word; closePop(); openSheet(w); lastWord = null; return; }
    closePop();
    const hit = wordAt(e.clientX, e.clientY); if (!hit) return;
    lastWord = hit.word;
    try { const r = document.createRange(); r.setStart(hit.node, hit.a); r.setEnd(hit.node, hit.b); mark = document.createElement('span'); mark.className = 'wtap'; r.surroundContents(mark); } catch (x) { mark = null; }
    downAt = { x: e.clientX, y: e.clientY };
    showPop(hit, 'rae');
    clearTimeout(holdT);
    holdT = setTimeout(() => { if (downAt) showPop(hit, 'ru'); }, 550);
  }, true);
  const cancelHold = () => { clearTimeout(holdT); downAt = null; };
  document.addEventListener('pointerup', cancelHold, true);
  document.addEventListener('pointercancel', cancelHold, true);
  document.addEventListener('pointermove', e => { if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 12) cancelHold(); }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest(TAP_SEL) && e.target.closest('#view')) e.preventDefault(); }, true);
  window.addEventListener('scroll', () => closePop(), true);

  // selection -> floating button (для текста вне упражнений)
  let fab = null, selT = null;
  function hideFab() { if (fab) fab.remove(); fab = null; }
  function onSel() {
    clearTimeout(selT);
    selT = setTimeout(() => {
      const s = window.getSelection(); const t = s ? s.toString().trim() : '';
      const a = s && s.anchorNode ? (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement) : null;
      if (!t || t.length > 40 || /\s/.test(t) || !/^[¿¡]?[a-záéíóúüñ-]+[.,;:!?]?$/i.test(t) || (a && a.closest('input,textarea,#dbox'))) { hideFab(); return; }
      if (!fab) { fab = el('<button class="pri" style="position:fixed;right:16px;bottom:78px;z-index:15;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.2)"></button>'); document.body.appendChild(fab); }
      const w = t.replace(/[¿¡.,;:!?]/g, '');
      fab.textContent = '📖 ' + w;
      fab.onclick = () => { hideFab(); openSheet(w); try { s.removeAllRanges(); } catch (e) { } };
    }, 250);
  }
  document.addEventListener('selectionchange', onSel);

  // ---------- Google-таблица со словарём ----------
  const SH = 'https://sheets.googleapis.com/v4/spreadsheets/', DR = 'https://www.googleapis.com/drive/v3/files';
  const DICT_TAG = () => ((A.cfg && A.cfg.APP_TAG) || 'espanolB1') + '-dict';
  const sheetIdFromUrl = u => { const m = String(u).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,})/) || String(u).match(/^([a-zA-Z0-9-_]{25,})$/); return m ? m[1] : null; };
  const gidFromUrl = u => { const m = String(u).match(/[#&?]gid=(\d+)/); return m ? m[1] : null; };
  async function allEntries() {
    const d = await db();
    return new Promise((res, rej) => {
      const out = []; const r = d.transaction(STORE).objectStore(STORE).openCursor();
      r.onsuccess = () => { const c = r.result; if (!c) return res(out); c.value.forEach(e => out.push([c.key, e.h, e.d.length > 49000 ? e.d.slice(0, 49000) : e.d, e.ru || ''])); c.continue(); };
      r.onerror = () => rej(r.error);
    });
  }
  async function listOwnSheets() {
    const q = encodeURIComponent(`appProperties has { key='app' and value='${DICT_TAG()}' } and trashed=false`);
    const f = await A.google.gapi(`${DR}?q=${q}&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime,createdTime)&spaces=drive`);
    return f.files || [];
  }
  // одна и та же таблица на всех устройствах: сначала та, что уже привязана, иначе самая свежая
  async function findOwnSheet() {
    const all = await listOwnSheets(); if (!all.length) return null;
    const known = localStorage.getItem('espB1.dictSheet');
    const f = all.find(x => x.id === known) || all[0];
    f.others = all.filter(x => x.id !== f.id);
    return f;
  }
  async function uploadToSheet(onProgress) {
    const rows = await allEntries();
    if (!rows.length) throw new Error('Сначала загрузите словарь в приложение');
    onProgress && onProgress('Вход в Google…', 0);
    await A.google.getToken(!A.google.linked());
    onProgress && onProgress('Подготовка таблицы…', 0.02);
    let file = await findOwnSheet(); let id;
    const total = rows.length + 1;
    if (file) {
      id = file.id;
      const meta = await A.google.gapi(`${SH}${id}?fields=sheets.properties`);
      const sp = meta.sheets[0].properties;
      await A.google.gapi(`${SH}${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ updateSheetProperties: { properties: { sheetId: sp.sheetId, title: 'Dict', gridProperties: { rowCount: total + 10, columnCount: 4, frozenRowCount: 1 } }, fields: 'title,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount' } }] }) });
      await A.google.gapi(`${SH}${id}/values/Dict!A1:D:clear`, { method: 'POST', body: '{}' });
    } else {
      const sh = await A.google.gapi(SH.slice(0, -1), { method: 'POST', body: JSON.stringify({ properties: { title: 'Español — словарь' }, sheets: [{ properties: { title: 'Dict', gridProperties: { rowCount: total + 10, columnCount: 4, frozenRowCount: 1 } } }] }) });
      id = sh.spreadsheetId;
      await A.google.gapi(`${DR}/${id}`, { method: 'PATCH', body: JSON.stringify({ appProperties: { app: DICT_TAG() } }) });
    }
    await A.google.gapi(`${SH}${id}/values/Dict!A1:D1?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [['key', 'headword', 'definition', 'ru']] }) });
    const CH = 3000;
    for (let i = 0; i < rows.length; i += CH) {
      const part = rows.slice(i, i + CH);
      await A.google.gapi(`${SH}${id}/values/Dict!A${i + 2}:D${i + 1 + part.length}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: part }) });
      onProgress && onProgress(`Выгрузка в Google-таблицу: ${(i + part.length).toLocaleString('ru')} из ${rows.length.toLocaleString('ru')} строк`, 0.05 + 0.95 * (i + part.length) / rows.length);
    }
    // проверка: последняя строка действительно записана
    onProgress && onProgress('Проверка таблицы…', 1);
    const last = rows.length + 1;
    const chk = await A.google.gapi(`${SH}${id}/values/Dict!A${last}:A${last + 1}`);
    const got = (chk.values || []);
    if (!got.length || String(got[0][0]) !== String(rows[rows.length - 1][0]) || got.length > 1) throw new Error(`Проверка не прошла: в таблице не та последняя строка (ожидалось ${rows.length.toLocaleString('ru')} строк). Попробуйте ещё раз.`);
    localStorage.setItem('espB1.dictSheet', id);
    await tx('meta', 'readwrite', s => s.get('info').onsuccess = function () { const v = this.result || {}; v.sheetId = id; s.put(v, 'info'); });
    return { id, rows: rows.length, others: (file && file.others) || [] };
  }
  function rowsToMap(rows, header) {
    // поддержка: key|headword|definition|ru (выгрузка приложения) и двуязычных таблиц es|ru|example
    const H = (header || []).map(h => String(h || '').trim().toLowerCase());
    const col = names => H.findIndex(h => names.includes(h));
    let iK = col(['key', 'clave']), iH = col(['headword', 'lema', 'palabra', 'word', 'es', 'español', 'испанский', 'слово']), iD = col(['definition', 'definición', 'def', 'significado', 'описание', 'толкование']), iR = col(['ru', 'русский', 'перевод', 'translation', 'traducción']), iE = col(['example', 'ejemplo', 'пример', 'ex']);
    if (iH < 0 && iK < 0) { iK = 0; iH = 1; iD = 2; iR = 3; }
    const map = new Map(); let n = 0;
    for (const r of rows) {
      const head = String(r[iH >= 0 ? iH : iK] || '').trim(); if (!head) continue;
      let def = iD >= 0 ? String(r[iD] || '').trim() : '';
      const ru = iR >= 0 ? String(r[iR] || '').trim() : '';
      const ex = iE >= 0 ? String(r[iE] || '').trim() : '';
      if (!def && ex) def = ex;
      if (!def && !ru) continue;
      const bare = head.replace(/^(el|la|los|las|un|una)\s+/i, '');
      const keys = iK >= 0 && r[iK] ? [norm(String(r[iK]))] : (parseLine(bare + '^' + (def || '-')) || { keys: [norm(bare)] }).keys;
      for (const k of keys) { if (!k) continue; let a = map.get(k); if (!a) map.set(k, a = []); a.push({ h: head, d: def || ru, ru }); n++; }
    }
    return { map, n };
  }
  function parseCSV(text) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else if (c !== '\r') f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  async function readPublic(id, gid, onProgress) {
    // таблица с доступом «все, у кого есть ссылка» — без входа, частями
    const out = []; let header = null; const CH = 5000;
    for (let off = 0; off < 2e6; off += CH) {
      const tq = encodeURIComponent(`select * limit ${CH} offset ${off}`);
      const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=0${gid ? '&gid=' + gid : ''}&tq=${tq}`;
      const r = await fetch(url, { credentials: 'omit' });
      const t = await r.text();
      if (!r.ok || /^\s*<!DOCTYPE|<html/i.test(t)) throw new Error('public');
      const rows = parseCSV(t).filter(x => x.some(v => v !== ''));
      if (off === 0) header = rows.shift();
      out.push(...rows);
      onProgress && onProgress(`Загружено строк: ${out.length.toLocaleString('ru')}`);
      if (rows.length < CH - 1) break;
    }
    return { header, rows: out };
  }
  async function readApi(id, onProgress) {
    const meta = await A.google.gapi(`${SH}${id}?fields=sheets.properties`);
    const title = meta.sheets[0].properties.title;
    const out = []; let header = null; const CH = 10000;
    for (let s = 1; s < 2e6; s += CH) {
      const r = await A.google.gapi(`${SH}${id}/values/${encodeURIComponent(`'${title}'!A${s}:F${s + CH - 1}`)}`);
      const rows = r.values || [];
      if (s === 1) header = rows.shift();
      out.push(...rows);
      onProgress && onProgress(`Загружено строк: ${out.length.toLocaleString('ru')}`);
      if (rows.length < CH - (s === 1 ? 1 : 0)) break;
    }
    return { header, rows: out };
  }
  async function loadFromSheet(idOrUrl, onProgress, opts = {}) {
    const id = sheetIdFromUrl(idOrUrl); if (!id) throw new Error('Не похоже на ссылку на Google-таблицу');
    let data = null, err = null;
    if (!opts.apiOnly) { try { data = await readPublic(id, gidFromUrl(idOrUrl), onProgress); } catch (e) { err = e; } }
    if (!data) {
      if (!A.google.on()) throw new Error('Таблица недоступна без входа. Откройте доступ «Все, у кого есть ссылка — читатель» или настройте вход через Google.');
      try { await A.google.getToken(!A.google.linked()); data = await readApi(id, onProgress); }
      catch (e) { throw new Error('Нет доступа к таблице. Владелец должен открыть доступ «Все, у кого есть ссылка — читатель». (' + e.message + ')'); }
    }
    const { map, n } = rowsToMap(data.rows, data.header);
    if (!map.size) throw new Error('В таблице не найдено слов. Нужны столбцы key/headword/definition/ru или es/ru/example.');
    return saveMap(map, n, { files: ['Google-таблица'], source: 'sheet', sheetId: id }, onProgress);
  }

  const sheetLinks = (id, others) => `Таблица словаря: <a href="https://docs.google.com/spreadsheets/d/${esc(id)}" target="_blank" rel="noopener">открыть</a>` +
    (others && others.length ? `<div style="color:var(--bad);margin-top:4px">На Google Диске есть ещё ${others.length} ${others.length === 1 ? 'таблица' : 'таблицы'} словаря (лишние копии) — их можно удалить: ${others.map((o, k) => `<a href="https://docs.google.com/spreadsheets/d/${esc(o.id)}" target="_blank" rel="noopener">копия ${k + 1}</a> (${new Date(o.createdTime || o.modifiedTime).toLocaleString('ru')})`).join(', ')}</div>` : '');

  // ---------- одна операция со словарём за раз ----------
  let JOB = null; // { label, text, frac }
  function paintJob() {
    const p = document.querySelector('#dprog'), bar = document.querySelector('#dbar');
    document.querySelectorAll('[data-djob]').forEach(b => b.disabled = !!JOB);
    if (!p || !JOB) { if (bar) bar.hidden = true; return; }
    p.style.color = ''; p.textContent = JOB.text || JOB.label + '…';
    if (bar) { bar.hidden = false; const f = JOB.frac; bar.firstChild.style.width = (f == null ? 5 : Math.max(2, Math.round(f * 100))) + '%'; bar.classList.toggle('indet', f == null); }
  }
  async function runJob(label, fn) {
    if (JOB) { toast('Уже выполняется: ' + JOB.label.toLowerCase() + '. Дождитесь окончания.'); return; }
    JOB = { label, text: label + '…', frac: 0 }; paintJob();
    const onP = (t, f) => { if (!JOB) return; JOB.text = t; if (f == null) { const m = /(\d+)\s*%/.exec(t); f = m ? +m[1] / 100 : null; } JOB.frac = f; paintJob(); };
    try { return await fn(onP); } finally { JOB = null; paintJob(); }
  }
  const beforeUnload = e => { if (JOB) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);

  // ---------- settings & drill integration ----------
  async function settingsCard(container) {
    const i = await info();
    const G = A.google;
    const srcTxt = i ? (i.source === 'sheet' ? 'из Google-таблицы' : (i.files || []).join(', ')) : '';
    const card = el(`<div class="card"><h2 style="margin-top:0">Словарь</h2>
      <div class="small mute">${i ? `Загружен: ${i.words.toLocaleString('ru')} слов (${esc(srcTxt)}), ${new Date(i.date).toLocaleDateString('ru')}.` : 'Не загружен. Источники: файлы RAE (Dict_A.csv, Dict_B-Z.csv), ваша Google-таблица или ссылка на чужую таблицу.'}</div>
      <div class="row" style="margin-top:10px"><label class="chip" style="border:1px solid var(--line);padding:10px 16px;border-radius:10px;margin:0;cursor:pointer">Файлы CSV<input type="file" id="dfiles" accept=".csv,.txt" multiple hidden data-djob></label>${i ? '<button class="ghost" id="ddel" style="color:var(--bad)">Удалить из браузера</button>' : ''}</div>
      <div style="margin-top:12px"><b class="small">Google-таблица</b></div>
      <div class="row" style="margin-top:6px">${G.on() ? `${i ? '<button id="dup" data-djob>Выгрузить словарь в мою таблицу</button>' : ''}<button id="downown" data-djob>Загрузить из моей таблицы</button>` : '<span class="small mute">Вход через Google не настроен (js/config.js) — доступна загрузка по публичной ссылке.</span>'}</div>
      <div id="dsheet" class="small" style="margin-top:6px"></div>
      <div class="row" style="margin-top:8px"><input type="text" id="durl" placeholder="ссылка на Google-таблицу со словарём" style="flex:1" autocapitalize="off"><button id="dlink" data-djob>Подключить</button></div>
      <div class="small" id="dprog" style="margin-top:6px;min-height:18px"></div>
      <div class="bar" id="dbar" hidden style="margin:4px 0 8px"><i style="width:0%"></i></div>
      <div class="small mute">Тап по слову в упражнении — толкование, удержание — русский перевод, второй тап — полная статья. Таблица по ссылке: столбцы <code>key | headword | definition | ru</code> (как в выгрузке) или <code>es | ru | example</code>. Чтобы другой человек подключил ваш словарь, откройте ему доступ к таблице «Все, у кого есть ссылка — читатель».</div></div>`);
    container.appendChild(card);
    // результат пишем в актуальную карточку: пока шла операция, страницу могли перерисовать
    const P = () => document.querySelector('#dprog') || card.querySelector('#dprog');
    const p = { set textContent(t) { P().textContent = t; }, get textContent() { return P().textContent; }, style: { set color(c) { P().style.color = c; } } };
    const fail = x => { p.style.color = 'var(--bad)'; p.textContent = 'Ошибка: ' + x.message; };
    const okDone = (r, t) => { p.style.color = ''; p.textContent = `${t}: ${r.words.toLocaleString('ru')} слов.`; VOC = null; toast('Словарь загружен'); setTimeout(() => A.go('settings'), 1200); };
    const sid = (i && i.sheetId) || localStorage.getItem('espB1.dictSheet');
    if (sid) card.querySelector('#dsheet').innerHTML = sheetLinks(sid, []) + ' · ссылку можно передать другому пользователю';
    if (G.on() && G.linked()) listOwnSheets().then(all => { if (all.length > 1) { const cur = all.find(x => x.id === sid) || all[0]; const el2 = document.querySelector('#dsheet'); if (el2) el2.innerHTML = sheetLinks(cur.id, all.filter(x => x.id !== cur.id)); } }).catch(() => { });
    card.querySelector('#dfiles').onchange = async e => {
      const files = [...e.target.files]; if (!files.length) return;
      e.target.value = '';
      try { const r = await runJob('Загрузка файлов словаря', onP => importFiles(files, onP)); if (r) okDone(r, 'Готово'); } catch (x) { fail(x); }
    };
    const d = card.querySelector('#ddel'); if (d) d.onclick = async () => { if (!confirm('Удалить словарь из браузера? Таблица на Google Диске останется.')) return; await tx(STORE, 'readwrite', s => s.clear()); await tx('meta', 'readwrite', s => s.delete('info')); A.go('settings'); };
    const up = card.querySelector('#dup'); if (up) up.onclick = async () => { try { const r = await runJob('Выгрузка словаря в таблицу', onP => uploadToSheet(onP)); if (!r) return; toast('Словарь выгружен в Google-таблицу'); p.style.color = ''; p.textContent = `Выгружено и проверено строк: ${r.rows.toLocaleString('ru')}.`; (document.querySelector('#dsheet') || card.querySelector('#dsheet')).innerHTML = sheetLinks(r.id, r.others); } catch (x) { fail(x); } };
    const own = card.querySelector('#downown'); if (own) own.onclick = async () => {
      try { const r = await runJob('Загрузка словаря из таблицы', async onP => { onP('Вход в Google…', null); await G.getToken(!G.linked()); onP('Поиск таблицы на Диске…', null); const f = await findOwnSheet(); if (!f) throw new Error('В вашем Google Диске нет таблицы словаря — сначала выгрузите словарь с устройства, где он загружен.'); return loadFromSheet(f.id, onP, { apiOnly: true }); }); if (r) okDone(r, 'Загружено из таблицы'); } catch (x) { fail(x); }
    };
    card.querySelector('#dlink').onclick = async () => {
      const u = card.querySelector('#durl').value.trim();
      if (!u) { p.style.color = 'var(--bad)'; p.textContent = 'Вставьте ссылку на таблицу'; return; }
      try { const r = await runJob('Подключение словаря по ссылке', onP => loadFromSheet(u, onP)); if (r) okDone(r, 'Подключено'); } catch (x) { fail(x); }
    };
    card.querySelector('#durl').oninput = () => { if (!JOB) p.textContent = ''; };
    paintJob(); // если операция уже идёт (ушли со страницы и вернулись) — показываем её ход
    // авто-предложение на новом устройстве
    if (!i && G.on() && G.linked()) { try { const f = await findOwnSheet(); if (f) { p.style.color = ''; p.innerHTML = 'На вашем Google Диске найден словарь — нажмите «Загрузить из моей таблицы».'; } } catch (e) { } }
  }
  function searchCard(container) {
    const card = el(`<div class="card"><div class="mute small">Поиск в словаре</div><div class="row"><input type="text" id="dq" placeholder="слово, напр. tengo, casas, alquiler" autocapitalize="off" style="flex:1"><button id="dgo">Найти</button></div><div id="dres" style="margin-top:10px"></div></div>`);
    container.appendChild(card);
    const go = () => { const q = card.querySelector('#dq').value.trim(); if (q) renderLookup(card.querySelector('#dres'), q); };
    card.querySelector('#dgo').onclick = go;
    card.querySelector('#dq').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  }
  A.hooks.settings.push(settingsCard);
  A.hooks.drill.push(searchCard);
  window.Dict = { lookup, importFiles, info, openSheet, candidates, loadFromSheet, uploadToSheet, rowsToMap, parseCSV };
})();
