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
    onProgress && onProgress('Сохранение в браузере…');
    await tx(STORE, 'readwrite', s => s.clear());
    const entries = [...map.entries()];
    for (let i = 0; i < entries.length; i += 5000) {
      const chunk = entries.slice(i, i + 5000);
      await tx(STORE, 'readwrite', s => { chunk.forEach(([k, v]) => s.put(v, k)); });
      onProgress && onProgress(`Сохранение: ${Math.round(100 * i / entries.length)}%`);
    }
    await tx('meta', 'readwrite', s => s.put({ words: map.size, entries: n, date: new Date().toISOString(), files: files.map(f => f.name) }, 'info'));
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
      try { const d = await A.unitData(u.id); d.words.forEach(w => { const keys = [w.es].concat(w.alt || []).map(k => norm(k.replace(/^(el|la|los|las)\s+/i, ''))); keys.forEach(k => { if (!VOC.has(k)) VOC.set(k, { w, unit: u }); }); }); } catch (e) { }
    }));
    (A.S().myWords || []).forEach(w => VOC.set(norm(w.es.replace(/^(el|la|los|las)\s+/i, '')), { w, unit: { title: 'Мои слова' } }));
    return VOC;
  }

  // ---------- rendering ----------
  function fmtDef(d) {
    // split numbered senses "1. … 2. …"
    const parts = d.split(/\s{1,2}(?=\d{1,2}\.\s)/);
    return parts.map(p => `<div style="margin:3px 0">${esc(p.trim())}</div>`).join('');
  }
  async function renderLookup(box, word) {
    const has = await info();
    box.innerHTML = '<div class="small mute">Поиск…</div>';
    const voc = await vocIndex();
    const res = has ? await lookup(word) : { word: norm(word), found: [] };
    const w0 = res.word;
    const keysForRu = [w0].concat(res.found.map(f => f.key)).concat(candidates(w0).slice(0, 12));
    const ru = keysForRu.map(k => voc.get(k)).find(Boolean);
    const head = res.found[0] ? res.found[0].key : w0;
    let html = `<div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="big">${esc(head)} ${A.spk(head)}</div>${head !== w0 ? `<div class="small mute">форма: ${esc(w0)}</div>` : ''}</div></div>`;
    if (ru) html += `<div class="fb ok" style="color:var(--ink)"><b>${esc(ru.w.ru)}</b> <span class="small mute">· ${esc(ru.w.es)} · ${esc(ru.unit.title)}</span>${ru.w.ex ? `<div class="small mute">${esc(ru.w.ex)}</div>` : ''}</div>`;
    else html += `<div class="small mute" style="margin:6px 0">Русского перевода в материалах курса нет.</div>`;
    if (!has) html += `<div class="fb warn" style="color:var(--ink)">Словарь RAE не загружен. Загрузите файлы в «Настройки → Словарь RAE».</div>`;
    else if (!res.found.length) html += `<div class="small mute">В словаре RAE не найдено.</div>`;
    res.found.forEach(f => f.entries.slice(0, 4).forEach(e => { html += `<div style="border-top:1px solid var(--line);padding:8px 0;font-size:15px"><b>${esc(e.h)}</b><div>${fmtDef(e.d.length > 1500 ? e.d.slice(0, 1500) + '…' : e.d)}</div></div>`; }));
    html += `<div class="row" style="margin-top:8px"><a class="chip" style="border:1px solid var(--line);text-decoration:none;color:inherit" target="_blank" rel="noopener" href="https://translate.google.com/?sl=es&tl=ru&text=${encodeURIComponent(head)}&op=translate">Перевести ↗</a><button class="chip" id="addmy">+ В мои слова</button></div>
      <div id="addform" style="display:none;margin-top:8px"><input type="text" id="myes" value="${esc(ru ? ru.w.es : head)}" placeholder="слово (с артиклем)"><input type="text" id="myru" style="margin-top:6px" value="${esc(ru ? ru.w.ru : '')}" placeholder="перевод на русский"><input type="text" id="myex" style="margin-top:6px" value="${esc(ru && ru.w.ex ? ru.w.ex : '')}" placeholder="пример (необязательно)"><div class="small" id="myerr" style="color:var(--bad);min-height:18px"></div><button class="pri" id="mysave">Сохранить</button></div>`;
    box.innerHTML = html;
    box.querySelector('#addmy').onclick = () => { box.querySelector('#addform').style.display = ''; box.querySelector('#myru').focus(); };
    box.querySelector('#myru').oninput = () => box.querySelector('#myerr').textContent = '';
    box.querySelector('#mysave').onclick = () => {
      const es = box.querySelector('#myes').value.trim(), r = box.querySelector('#myru').value.trim(), ex = box.querySelector('#myex').value.trim();
      if (!es || !r) { box.querySelector('#myerr').textContent = 'Заполните слово и перевод'; return; }
      A.addMyWord({ es, ru: r, ex });
      VOC && VOC.set(norm(es.replace(/^(el|la|los|las)\s+/i, '')), { w: { es, ru: r, ex }, unit: { title: 'Мои слова' } });
      toast('Добавлено в «Мои слова»'); box.querySelector('#addform').style.display = 'none';
    };
  }

  // ---------- bottom sheet ----------
  let sheet = null;
  function openSheet(word) {
    closeSheet();
    sheet = el(`<div style="position:fixed;left:0;right:0;bottom:0;max-height:70vh;overflow:auto;background:var(--card);border-top:1px solid var(--line);border-radius:16px 16px 0 0;padding:14px 16px 24px;z-index:20;box-shadow:0 -8px 30px rgba(0,0,0,.15)"><div style="max-width:720px;margin:0 auto"><div class="row" style="justify-content:space-between"><span class="lvl">Словарь</span><button class="ghost" id="dclose" aria-label="Закрыть">✕</button></div><div id="dbox"></div></div></div>`);
    document.body.appendChild(sheet);
    sheet.querySelector('#dclose').onclick = closeSheet;
    renderLookup(sheet.querySelector('#dbox'), word);
  }
  function closeSheet() { if (sheet) sheet.remove(); sheet = null; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

  // selection -> floating button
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
  document.addEventListener('dblclick', e => { if (e.target.closest('input,textarea,button')) return; onSel(); });

  // ---------- settings & drill integration ----------
  async function settingsCard(container) {
    const i = await info();
    const card = el(`<div class="card"><h2 style="margin-top:0">Словарь RAE</h2>
      <div class="small mute">${i ? `Загружен: ${i.words.toLocaleString('ru')} слов (${i.files.join(', ')}), ${new Date(i.date).toLocaleDateString('ru')}.` : 'Не загружен. Выберите файлы Dict_A.csv и Dict_B-Z.csv — словарь сохранится только в этом браузере и в репозиторий не попадёт.'}</div>
      <div class="row" style="margin-top:10px"><label class="chip" style="border:1px solid var(--line);padding:10px 16px;border-radius:10px;margin:0;cursor:pointer">${i ? 'Загрузить заново' : 'Выбрать файлы'}<input type="file" id="dfiles" accept=".csv,.txt" multiple hidden></label>${i ? '<button class="ghost" id="ddel" style="color:var(--bad)">Удалить словарь</button>' : ''}</div>
      <div class="small" id="dprog" style="margin-top:6px"></div>
      <div class="small mute" style="margin-top:6px">Как пользоваться: выделите слово двойным кликом (на телефоне — долгим нажатием) и нажмите кнопку «📖». Русский перевод показывается, если слово есть в материалах курса или в «Моих словах».</div></div>`);
    container.appendChild(card);
    card.querySelector('#dfiles').onchange = async e => {
      const files = [...e.target.files]; if (!files.length) return;
      const p = card.querySelector('#dprog');
      try { const r = await importFiles(files, t => p.textContent = t); p.textContent = `Готово: ${r.words.toLocaleString('ru')} слов.`; toast('Словарь загружен'); IRR = null; setTimeout(() => A.go('settings'), 900); }
      catch (x) { p.style.color = 'var(--bad)'; p.textContent = 'Ошибка: ' + x.message; }
    };
    const d = card.querySelector('#ddel'); if (d) d.onclick = async () => { if (!confirm('Удалить словарь из браузера?')) return; await tx(STORE, 'readwrite', s => s.clear()); await tx('meta', 'readwrite', s => s.delete('info')); A.go('settings'); };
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
  window.Dict = { lookup, importFiles, info, openSheet, candidates };
})();
