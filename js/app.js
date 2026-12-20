/* Español A1→B2 — движок приложения.
   Данные курса: data/course.json + data/lessons/*.json + data/vocab/*.json
   Прогресс: localStorage + (опционально) Google-таблица на Диске пользователя. */
(() => {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const view = $('#view');
  const DAY = 864e5, MIN = 6e4;
  const LKEY = 'espB1.state.v1';
  const LEVELS = ['A1', 'A2', 'B1', 'B2'];

  // ---------- state ----------
  const defState = () => ({
    device: 'd' + Math.random().toString(36).slice(2, 8),
    cards: {}, lessons: {}, sessions: {}, log: [], logSynced: 0,
    settings: { minutes: 20, newWords: 10, newItems: 8, startLevel: 'A1', rate: 0.95, voice: '', sound: true, myVerbs: [], myTenses: ['pres'], verbsDaily: true, verbsPerDay: 5, verbsUpd: 0, verbPool: 100, verbsNew: 5, ai: 'claude', font: 100, cpEvery: 6 },
    sheetId: '', lastSync: 0, pointer: { grammar: '', vocab: '' }, myWords: []
  });
  let S = load();
  if (S.settings.autoSpeak === false && S.settings.sound === true && !S.settings._mig) { S.settings.sound = false; }
  S.settings._mig = 1; delete S.settings.autoSpeak;
  function load() {
    try { const s = JSON.parse(localStorage.getItem(LKEY)); if (s) return Object.assign(defState(), s, { settings: Object.assign(defState().settings, s.settings || {}) }); } catch (e) { }
    return defState();
  }
  let saveT;
  function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LKEY, JSON.stringify(S)); } catch (e) { toast('Не удалось сохранить прогресс в браузере'); } }, 200); }
  const today = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  // ---------- utils ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/\n/g, '<br>');
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = a => a[Math.random() * a.length | 0];
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');
  const norm = s => String(s).toLowerCase().replace(/[¿¡?!.,;:«»"“”()…]/g, ' ').replace(/[’`´]/g, "'").replace(/\s+/g, ' ').trim();
  const normKeepN = s => norm(s).normalize('NFC');
  function check(given, answers) {
    const g = normKeepN(given); if (!g) return 'empty';
    const A = (Array.isArray(answers) ? answers : [answers]).map(normKeepN);
    if (A.includes(g)) return 'ok';
    const gs = strip(g);
    if (A.some(a => strip(a.normalize('NFD')) === gs.normalize('NFD') || strip(a) === gs)) return 'accent';
    return 'bad';
  }
  function toast(t, ms = 2200) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), ms); }
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  // ---------- speech ----------
  let voices = [];
  function loadVoices() { try { voices = speechSynthesis.getVoices().filter(v => /^es/i.test(v.lang)); } catch (e) { } }
  if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
  function speak(text, force) {
    if (!('speechSynthesis' in window) || !text) return;
    if (!force && !S.settings.sound) return;
    try {
      const u = new SpeechSynthesisUtterance(String(text).replace(/\[|\]|_+/g, ' '));
      u.lang = 'es-ES'; u.rate = S.settings.rate || 0.95;
      const v = voices.find(v => v.name === S.settings.voice) || voices.find(v => v.lang === 'es-ES') || voices[0];
      if (v) u.voice = v;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) { }
  }
  const spk = t => `<button class="speak" data-say="${esc(t)}" aria-label="Озвучить">🔊</button>`;
  document.addEventListener('click', e => { const b = e.target.closest('[data-say]'); if (b) { e.preventDefault(); speak(b.dataset.say, true); } });

  // ---------- data ----------
  let COURSE = null; const UNITS = {}; const cache = {};
  async function loadCourse() {
    const r = await fetch('data/course.json', { cache: 'no-cache' });
    COURSE = await r.json();
    COURSE.units.forEach((u, i) => { u.idx = i; UNITS[u.id] = u; });
    try { VERBS = await (await fetch('data/verbs.json')).json(); VERBS.forEach(x => VMAP[x.v] = x); } catch (e) { VERBS = []; }
  }
  let VERBS = []; const VMAP = {};
  const IMPERS = ['llover', 'nevar'];
  const verbPool = () => { const n = S.settings.verbPool || 0; return n ? VERBS.slice(0, n >= 9999 ? VERBS.length : n) : []; };
  async function unitData(id) {
    if (id === 'my') return { id: 'my', kind: 'vocab', title: 'Мои слова', words: (S.myWords || []).map(w => w.ru ? w : Object.assign({}, w, { ru: w.def || '' })) };
    if (cache[id]) return cache[id];
    const u = UNITS[id]; const r = await fetch('data/' + u.file);
    const d = await r.json(); d.id = id; d.kind = u.kind; cache[id] = d; return d;
  }
  const wordKey = w => w.es.replace(/^(el|la|los|las|un|una)\s+/i, '').trim();
  // все допустимые написания слова: «humano, -a» → humano / humana / humano, -a; «a / b» → a, b; с артиклем и без
  function answersOf(w) {
    const out = [w.es, wordKey(w)].concat(w.alt || []);
    const base = wordKey(w);
    const m = base.match(/^(.+?),\s*-?([a-záéíóúñ]+)$/i);
    if (m && !/^(el|la|los|las) /i.test(m[2])) {
      const masc = m[1].trim(), suf = m[2];
      const fem = suf.length > 3 ? suf : (masc.endsWith('o') ? masc.slice(0, -1) + suf : masc + suf);
      out.push(masc, fem);
    }
    base.split(/\s*[\/;]\s*/).forEach(x => { if (x && x !== base) out.push(x, x.replace(/^(el|la|los|las)\s+/i, '')); });
    w.es.split(/,\s*(?=(el|la|los|las)\s)/i).forEach(x => { if (x && /^(el|la|los|las)\s/i.test(x)) out.push(x.trim(), x.replace(/^(el|la|los|las)\s+/i, '').trim()); });
    return [...new Set(out.filter(Boolean))];
  }
  const lessonState = id => S.lessons[id] || (S.lessons[id] = { theory: 0, test: 0, done: 0, upd: 0 });
  const touchLesson = id => { lessonState(id).upd = Date.now(); save(); };

  // ---------- SRS (SM-2) ----------
  function card(id) { return S.cards[id]; }
  function grade(id, q, kind) {
    const now = Date.now();
    let c = S.cards[id] || { id, due: now, iv: 0, ef: 2.5, reps: 0, lapses: 0, upd: now };
    if (q < 3) { c.reps = 0; c.iv = 0; c.lapses++; c.due = now + 10 * MIN; }
    else {
      c.reps++;
      c.iv = c.reps === 1 ? 1 : c.reps === 2 ? 3 : Math.round(c.iv * c.ef);
      c.ef = Math.max(1.3, c.ef + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
      c.due = now + c.iv * DAY - 2 * 3600e3;
    }
    c.upd = now; S.cards[id] = c;
    S.log.push([new Date(now).toISOString(), id, kind || '', q >= 3 ? 1 : 0, 0, S.device]);
    if (S.log.length > 8000) { const cut = S.log.length - 6000; S.log = S.log.slice(cut); S.logSynced = Math.max(0, S.logSynced - cut); }
    const d = S.sessions[today()] || (S.sessions[today()] = { sec: 0, n: 0, ok: 0, upd: 0 });
    d.n++; if (q >= 3) d.ok++; d.upd = now;
    save();
  }
  const dueCards = () => Object.values(S.cards).filter(c => c.due <= Date.now()).sort((a, b) => a.due - b.due);

  // ---------- exercises: build from data ----------
  function lessonItems(L) {
    return (L.exercises || []).map((x, i) => Object.assign({ cid: 'i:' + L.id + ':' + i, unit: L.id }, x));
  }
  function testItems(L) { return (L.test || []).map((x, i) => Object.assign({ cid: 't:' + L.id + ':' + i, unit: L.id, test: 1 }, x)); }
  function drillItems(L, n = 3) {
    if (!L.drills) return [];
    const out = [];
    for (let k = 0; k < n; k++) {
      const d = pick(L.drills);
      const v = pick(d.verbs), t = pick(d.tenses);
      let persons = d.persons || [0, 1, 2, 3, 4, 5];
      if (t === 'imp' || t === 'impneg') persons = persons.filter(p => p > 0);
      if (IMPERS.includes(v.replace(/se$/, ''))) persons = [2];
      if ((v === 'haber' || IMPERS.includes(v)) && (t === 'imp' || t === 'impneg')) continue;
      if (t === 'ger' || t === 'part') persons = [0];
      const p = pick(persons);
      const forms = Conj.conj(v, t);
      const ans = forms[t === 'ger' || t === 'part' ? 0 : p];
      if (!ans) continue;
      out.push({ t: 'conj', cid: 'd:' + L.id, unit: L.id, verb: v, tense: t, person: p, a: [ans], noSrs: 1 });
    }
    return out;
  }
  const exsOf = w => w.exs && w.exs.length ? w.exs : (w.ex ? [w.ex] : []);
  const exRu = (w, x) => { const L = exsOf(w), i = L.indexOf(x); return (w.exr && i >= 0 && w.exr[i]) || ''; };
  const exLine = (w, x, sp) => { const r = exRu(w, x); return `${esc(x)}${sp ? ' ' + spk(x) : ''}${r ? `<div class="exru">${esc(r)}</div>` : ''}`; };
  function wordItems(V, w, mode, force) {
    const key = wordKey(w), cid = 'w:' + V.id + ':' + key;
    const c = card(cid);
    const reps = c ? c.reps : 0;
    const pool = V.words.filter(x => x !== w);
    const art = /^(el|la|los|las)\s/i.test(w.es) && !w.es.includes(',') && !w.es.includes('/') ? w.es.split(' ')[0].toLowerCase() : null;
    let clozeKey = null, clozeEx = null;
    for (const ex of shuffle(exsOf(w))) { const k0 = [key].concat(w.alt || [], answersOf(w).filter(x => !/[,\/]/.test(x))).find(k => k && new RegExp('(^|[^a-záéíóúñü])' + escRe(k) + '([^a-záéíóúñü]|$)', 'i').test(ex)); if (k0) { clozeKey = k0; clozeEx = ex; break; } }
    const cloze = !!clozeKey;
    let kinds;
    if (mode === 'test') kinds = ['wchoice', 'wrev', 'wtype', 'waudio'].concat(cloze ? ['wcloze'] : []);
    else if (!c) kinds = ['wchoice'];
    else if (reps < 1) kinds = ['wchoice', 'wrev'];
    else if (reps < 3) kinds = ['wrev', 'waudio'].concat(cloze ? ['wcloze'] : []).concat(art ? ['wart'] : []);
    else kinds = ['wtype', 'wtype', 'waudio'].concat(cloze ? ['wcloze'] : []).concat(art ? ['wart'] : []);
    if (!S.settings.sound) kinds = kinds.filter(x => x !== 'waudio'); if (!kinds.length) kinds = ['wrev'];
    let k = pick(kinds);
    if (force && (force !== 'wcloze' || cloze) && (force !== 'wart' || art)) k = force;
    return { t: k, cid, unit: V.id, w, art, key, clozeKey, clozeEx, distract: shuffle(pool).slice(0, 3) };
  }
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ---------- exercise rendering ----------
  // Each renderer: (item, done(result,{given})) -> element. result: 'ok'|'accent'|'bad'
  const SPECIAL = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', '¿', '¡'];
  function keysFor(input) {
    const k = el(`<div class="keys">${SPECIAL.map(c => `<button type="button" tabindex="-1">${c}</button>`).join('')}</div>`);
    k.addEventListener('mousedown', e => e.preventDefault());
    k.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const inp = typeof input === 'function' ? input() : input; if (!inp) return;
      const s = inp.selectionStart ?? inp.value.length, en = inp.selectionEnd ?? s;
      inp.value = inp.value.slice(0, s) + b.textContent + inp.value.slice(en);
      inp.focus(); inp.setSelectionRange(s + 1, s + 1);
    });
    return k;
  }
  function feedback(box, res, correct, exp) {
    const cls = res === 'ok' ? 'ok' : res === 'accent' ? 'warn' : 'bad';
    const head = res === 'ok' ? 'Верно!' : res === 'accent' ? 'Почти: проверьте ударение / ñ' : 'Неверно';
    const f = el(`<div class="fb ${cls}"><b>${head}</b>${res !== 'ok' && correct ? `<div>Правильно: <b>${esc(correct)}</b> ${spk(correct)}</div>` : ''}${exp ? `<div class="exp">${md(exp)}</div>` : ''}</div>`);
    box.appendChild(f); return f;
  }
  function fillBlanks(q, html) { return md(q).replace(/_{3,}/g, html); }

  const R = {};
  R.choice = (it, done) => {
    const box = el(`<div><div class="q">${fillBlanks(it.q, '<span class="gap">&nbsp;</span>')}</div></div>`);
    const order = shuffle(it.o.map((o, i) => i));
    order.forEach(i => {
      const b = el(`<button class="opt">${md(it.o[i])}</button>`);
      b.onclick = () => {
        if (box.dataset.ans) return; box.dataset.ans = 1;
        const ok = i === it.a;
        b.classList.add(ok ? 'ok' : 'bad');
        box.querySelectorAll('.opt')[order.indexOf(it.a)].classList.add('ok');
        const g = $('.gap', box); if (g) g.textContent = it.o[it.a];
        feedback(box, ok ? 'ok' : 'bad', null, it.ex);
        speak(fullSentence(it.q, it.o[it.a]));
        done(ok ? 'ok' : 'bad', it.o[i]);
      };
      box.appendChild(b);
    });
    return box;
  };
  const fullSentence = (q, a) => /_{3,}/.test(q) ? q.replace(/_{3,}/, a).replace(/\(.*?\)/g, '') : '';
  R.input = (it, done) => {
    const box = el(`<div><div class="q">${fillBlanks(it.q, '<input class="gapin" type="text" autocomplete="off" autocapitalize="off" spellcheck="false">')}</div></div>`);
    let inp = $('input', box);
    if (!inp) { inp = el('<input type="text" autocomplete="off" autocapitalize="off" spellcheck="false">'); box.appendChild(inp); }
    if (it.hint) box.appendChild(el(`<div class="small mute" style="margin-top:6px">Подсказка: ${md(it.hint)}</div>`));
    box.appendChild(keysFor(inp));
    const err = el('<div class="small" style="color:var(--bad);min-height:18px"></div>'); box.appendChild(err);
    const submit = () => {
      if (box.dataset.ans) return true;
      const r = check(inp.value, it.a);
      if (r === 'empty') { err.textContent = 'Введите ответ'; return false; }
      box.dataset.ans = 1; inp.disabled = true; err.textContent = '';
      feedback(box, r, it.a[0], it.ex); speak(fullSentence(it.q, it.a[0]) || it.a[0]); done(r, inp.value.trim()); return true;
    };
    inp.addEventListener('input', () => err.textContent = '');
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    box.submit = submit; box.focusEl = inp; return box;
  };
  R.tr = (it, done) => {
    const box = el(`<div><div class="small mute">Переведите на испанский</div><div class="q">${md(it.ru)}</div></div>`);
    const inp = el('<textarea rows="2" autocapitalize="off" spellcheck="false"></textarea>'); box.appendChild(inp); box.appendChild(keysFor(inp));
    const err = el('<div class="small" style="color:var(--bad);min-height:18px"></div>'); box.appendChild(err);
    const submit = () => {
      if (box.dataset.ans) return true;
      const r = check(inp.value, it.a);
      if (r === 'empty') { err.textContent = 'Введите перевод'; return false; }
      box.dataset.ans = 1; inp.disabled = true; err.textContent = '';
      feedback(box, r, it.a[0], (r === 'bad' && it.a.length > 1 ? 'Также можно: ' + it.a.slice(1).join(' / ') + '\n' : '') + (it.ex || '')); speak(it.a[0]); done(r, inp.value.trim()); return true;
    };
    inp.addEventListener('input', () => err.textContent = '');
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } });
    box.submit = submit; box.focusEl = inp; return box;
  };
  R.order = (it, done) => {
    const words = it.a.replace(/([¿¡])\s*/g, '$1').split(/\s+/);
    const box = el(`<div><div class="small mute">Соберите фразу</div>${it.ru ? `<div class="q">${md(it.ru)}</div>` : ''}<div class="ans" style="min-height:48px;border-bottom:1px solid var(--line);padding:6px 0"></div><div class="pool" style="padding:8px 0"></div></div>`);
    const ans = $('.ans', box), pool = $('.pool', box);
    let tries = 0;
    shuffle(words.map((w, i) => i)).forEach(i => {
      const b = el(`<button class="chip">${esc(words[i])}</button>`);
      b.onclick = () => { if (box.dataset.ans) return; (b.parentNode === pool ? ans : pool).appendChild(b); };
      pool.appendChild(b);
    });
    const err = el('<div class="small" style="color:var(--bad);min-height:18px"></div>'); box.appendChild(err);
    box.submit = () => {
      if (box.dataset.ans) return true;
      if (pool.children.length) { err.textContent = 'Используйте все слова'; return false; }
      const given = [...ans.children].map(b => b.textContent).join(' ');
      const alts = [it.a].concat(it.alt || []);
      const r = check(given, alts) === 'bad' ? 'bad' : 'ok';
      box.dataset.ans = 1; err.textContent = '';
      feedback(box, r, it.a, it.ex); speak(it.a); done(r, given); return true;
    };
    return box;
  };
  R.gaps = (it, done) => {
    const answers = []; let k = 0;
    const html = md(it.q).replace(/\[(.+?)\]/g, (m, a) => { answers.push(a.split('|')); return `<input class="gapin" data-k="${k++}" type="text" autocomplete="off" autocapitalize="off" spellcheck="false">`; });
    const box = el(`<div><div class="small mute">${it.bank ? 'Заполните пропуски словами из списка' : 'Заполните пропуски'}</div><div class="q" style="line-height:2.1">${html}</div></div>`);
    if (it.bank) {
      const bank = el('<div class="pool"></div>');
      shuffle(answers.map(a => a[0]).concat(it.extra || [])).forEach(w => {
        const b = el(`<button class="chip">${esc(w)}</button>`);
        b.onclick = () => { if (box.dataset.ans) return; const inp = last || [...box.querySelectorAll('input.gapin')].find(i => !i.value); if (inp) { inp.value = w; inp.focus(); } };
        bank.appendChild(b);
      });
      box.insertBefore(bank, box.children[1]);
    }
    let last = null;
    box.querySelectorAll('input.gapin').forEach(i => i.addEventListener('focus', () => last = i));
    box.appendChild(keysFor(() => last));
    const err = el('<div class="small" style="color:var(--bad);min-height:18px"></div>'); box.appendChild(err);
    box.submit = () => {
      if (box.dataset.ans) return true;
      const ins = [...box.querySelectorAll('input.gapin')];
      if (ins.some(i => !i.value.trim())) { err.textContent = 'Заполните все пропуски'; return false; }
      box.dataset.ans = 1; err.textContent = '';
      let worst = 'ok';
      const given = ins.map(i => i.value.trim());
      ins.forEach((i, n) => {
        const r = check(i.value, answers[n]); i.disabled = true;
        i.style.color = r === 'ok' ? 'var(--ok)' : r === 'accent' ? 'var(--warn)' : 'var(--bad)';
        if (r !== 'ok') { i.title = answers[n][0]; i.value = i.value + ' → ' + answers[n][0]; i.style.minWidth = (i.value.length * 0.62) + 'em'; }
        if (r === 'bad') worst = 'bad'; else if (r === 'accent' && worst === 'ok') worst = 'accent';
      });
      feedback(box, worst, null, it.ex);
      speak(it.q.replace(/\[(.+?)\]/g, (m, a) => a.split('|')[0]).replace(/\*/g, ''));
      done(worst, given.join(' | ')); return true;
    };
    box.focusEl = box.querySelector('input.gapin'); return box;
  };
  R.match = (it, done) => {
    const box = el(`<div><div class="small mute">Соедините пары</div><div class="match" style="margin-top:8px"><div class="l"></div><div class="r"></div></div></div>`);
    const L = $('.l', box), Rr = $('.r', box);
    let sel = null, errors = 0, left = it.pairs.length;
    const lb = it.pairs.map((p, i) => { const b = el(`<button class="opt">${md(p[0])}</button>`); b.dataset.i = i; return b; });
    const rb = it.pairs.map((p, i) => { const b = el(`<button class="opt">${md(p[1])}</button>`); b.dataset.i = i; return b; });
    shuffle(lb).forEach(b => L.appendChild(b)); shuffle(rb).forEach(b => Rr.appendChild(b));
    const click = (b, side) => {
      if (b.classList.contains('done')) return;
      if (!sel || sel.side === side) { if (sel) sel.b.classList.remove('sel'); sel = { b, side }; b.classList.add('sel'); if (side === 'l') speak(b.textContent); return; }
      if (sel.b.dataset.i === b.dataset.i) {
        [sel.b, b].forEach(x => { x.classList.remove('sel'); x.classList.add('done', 'ok'); });
        sel = null; left--;
        if (!left) { const r = errors === 0 ? 'ok' : errors <= 1 ? 'accent' : 'bad'; feedback(box, r === 'accent' ? 'ok' : r, null, (errors ? 'Ошибок: ' + errors + '. ' : '') + (it.ex || '')); done(r === 'accent' ? 'ok' : r, 'ошибок при сопоставлении: ' + errors); }
      } else { errors++; b.classList.add('bad'); setTimeout(() => b.classList.remove('bad'), 500); }
    };
    lb.forEach(b => b.onclick = () => click(b, 'l')); rb.forEach(b => b.onclick = () => click(b, 'r'));
    box.auto = true; return box;
  };
  function verbCardItems(v, n) {
    const ts = (S.settings.myTenses || []).length ? S.settings.myTenses : ['pres'];
    const seen = new Set(), out = [];
    for (const x of drillItems({ id: 'vb', drills: [{ tenses: ts, verbs: [v] }] }, n * 4)) {
      const id = x.tense + x.person; if (seen.has(id)) continue; seen.add(id);
      out.push(Object.assign(x, { cid: 'vb:' + v, noSrs: 0 })); if (out.length >= n) break;
    }
    return out;
  }
  R.vintro = (it, done) => {
    const x = it.vb; const ts = (S.settings.myTenses || []).length ? S.settings.myTenses : ['pres'];
    const t = ts.includes('pres') ? 'pres' : ts[0];
    const box = el(`<div><div class="small mute">Новый глагол · №${x.r} по частотности</div><div class="big" style="font-size:28px;margin:6px 0">${esc(x.v)} ${spk(x.v)}</div><div style="font-size:18px;margin-bottom:8px">${esc(x.ru)}</div><div class="theory">${conjTable([x.v], t)}</div><div class="small mute">${Conj.TENSES[t]}. Дальше — два вопроса на спряжение.</div></div>`);
    setTimeout(() => speak(x.v), 150);
    box.submit = () => { done('intro'); return true; }; box.isIntro = true; return box;
  };
  R.conj = (it, done) => {
    const pers = it.tense === 'ger' || it.tense === 'part' ? '' : Conj.PERS[it.person];
    const vi = VMAP[it.verb] || VMAP[it.verb.replace(/se$/, '')];
    const sub = Object.assign({}, it, { t: 'input', q: `**${Conj.TENSES[it.tense]}**${pers ? ' · ' + pers : ''}\n*${it.verb}* → ___`, hint: vi ? vi.ru : it.hint });
    return R.input(sub, done);
  };
  // vocabulary
  R.wintro = (it, done) => {
    const w = it.w;
    const box = el(`<div style="text-align:center;padding:12px 0"><div class="small mute">Новое слово</div><div class="big" style="font-size:30px;margin:8px 0">${esc(w.es)} ${spk(w.es)}</div><div style="font-size:20px">${esc(w.ru)}</div>${exsOf(w).slice(0, 3).map(x => `<div class="mute tapwords" style="margin-top:10px">${exLine(w, x, 1)}</div>`).join('')}</div>`);
    setTimeout(() => speak(w.es), 150);
    box.submit = () => { done('intro'); return true; }; box.isIntro = true; return box;
  };
  function optList(box, opts, correctIdx, onPick) {
    opts.forEach((o, i) => {
      const b = el(`<button class="opt">${esc(o)}</button>`);
      b.onclick = () => { if (box.dataset.ans) return; box.dataset.ans = 1; const ok = i === correctIdx; b.classList.add(ok ? 'ok' : 'bad'); box.querySelectorAll('.opt')[correctIdx].classList.add('ok'); onPick(ok, o); };
      box.appendChild(b);
    });
  }
  R.wchoice = (it, done) => {
    const w = it.w, opts = shuffle([w].concat(it.distract));
    const box = el(`<div><div class="small mute">Что значит?</div><div class="q big">${esc(w.es)} ${spk(w.es)}</div></div>`);
    setTimeout(() => speak(w.es), 150);
    optList(box, opts.map(o => o.ru), opts.indexOf(w), (ok, g) => { feedback(box, ok ? 'ok' : 'bad', null, w.ex ? w.ex : ''); done(ok ? 'ok' : 'bad', g); });
    return box;
  };
  R.wrev = (it, done) => {
    const w = it.w, opts = shuffle([w].concat(it.distract));
    const box = el(`<div><div class="small mute">Как сказать по-испански?</div><div class="q big">${esc(w.ru)}</div></div>`);
    optList(box, opts.map(o => o.es), opts.indexOf(w), (ok, g) => { speak(w.es); feedback(box, ok ? 'ok' : 'bad', null, ''); done(ok ? 'ok' : 'bad', g); });
    return box;
  };
  R.waudio = (it, done) => {
    const w = it.w, opts = shuffle([w].concat(it.distract));
    const box = el(`<div style=""><div class="small mute">Послушайте и выберите перевод</div><div class="q"><button class="pri" data-say="${esc(w.es)}">🔊 Прослушать</button></div></div>`);
    setTimeout(() => speak(w.es, true), 200);
    optList(box, opts.map(o => o.ru), opts.indexOf(w), (ok, g) => { feedback(box, ok ? 'ok' : 'bad', w.es, ''); done(ok ? 'ok' : 'bad', g); });
    return box;
  };
  R.wtype = (it, done) => {
    const w = it.w;
    const sub = { t: 'input', q: `${w.ru}`, a: answersOf(w), hint: it.art ? 'с артиклем или без' : '' };
    const b = R.input(sub, (r, g) => { done(r, g); });
    b.insertBefore(el('<div class="small mute">Напишите по-испански</div>'), b.firstChild);
    return b;
  };
  R.wcloze = (it, done) => {
    const w = it.w, re = new RegExp(escRe(it.clozeKey || it.key), 'i');
    const ex = it.clozeEx || exsOf(w)[0] || '';
    const m = ex.match(re);
    const sub = { t: 'input', q: ex.replace(re, '___'), a: [m ? m[0] : it.key], hint: w.ru };
    return R.input(sub, done);
  };
  R.wart = (it, done) => {
    const w = it.w;
    const box = el(`<div><div class="small mute">Какой артикль?</div><div class="q big">___ ${esc(it.key)} <span class="small mute">(${esc(w.ru)})</span></div></div>`);
    const opts = /s$/.test(it.art) ? ['los', 'las'] : ['el', 'la'];
    optList(box, opts, opts.indexOf(it.art), (ok, g) => { speak(w.es); feedback(box, ok ? 'ok' : 'bad', w.es, w.note || ''); done(ok ? 'ok' : 'bad', g); });
    return box;
  };
  R.theory = (it, done) => {
    const box = el(`<div class="theory"><div class="small mute">Теория</div><h2 style="margin:4px 0 0">${esc(it.L.title)}</h2><div class="mute">${esc(it.L.titleRu || '')}</div>${theoryHtml(it.L)}</div>`);
    box.submit = () => { lessonState(it.L.id).theory = 1; touchLesson(it.L.id); done('intro'); return true; }; box.isIntro = true; return box;
  };
  function theoryHtml(L) {
    return (L.theory || []).map(b => {
      if (b.h) return `<h3>${md(b.h)}</h3>`;
      if (b.p) return `<p>${md(b.p)}</p>`;
      if (b.note) return `<div class="fb warn" style="color:var(--ink)">${md(b.note)}</div>`;
      if (b.list) return `<ul>${b.list.map(x => `<li>${md(x)}</li>`).join('')}</ul>`;
      if (b.ex) return `<div class="ex">${b.ex.map(e => Array.isArray(e) ? `<div>${md(e[0])} ${spk(e[0].replace(/\*/g, ''))}<div class="small mute">${md(e[1] || '')}</div></div>` : `<div>${md(e)}</div>`).join('')}</div>`;
      if (b.table) return `<div style="overflow-x:auto"><table>${b.table.head ? `<tr>${b.table.head.map(h => `<th>${md(h)}</th>`).join('')}</tr>` : ''}${b.table.rows.map(r => `<tr>${r.map(c => `<td>${md(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
      if (b.conj) return conjTable(b.conj.verbs, b.conj.tense);
      return '';
    }).join('');
  }
  function conjTable(verbs, tense) {
    const f = verbs.map(v => Conj.conj(v, tense));
    if (tense === 'ger' || tense === 'part') return `<div style="overflow-x:auto"><table>${verbs.map((v, i) => `<tr><td class="mute">${esc(v)}</td><td>${esc(f[i][0])}</td></tr>`).join('')}</table></div>`;
    const P = tense === 'imp' || tense === 'impneg' ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5];
    return `<div style="overflow-x:auto"><table><tr><th></th>${verbs.map(v => `<th>${esc(v)}</th>`).join('')}</tr>${P.map(p => `<tr><td class="mute">${Conj.PERS[p]}</td>${f.map(x => `<td>${esc(x[p])}</td>`).join('')}</tr>`).join('')}</table></div>`;
  }

  // ---------- «Спросить нейросеть» и перевод фразы ----------
  // prefill: сайт сам подставляет текст из ?q=; иначе вопрос копируется в буфер — вставить в чат (Ctrl+V)
  const AI = {
    claude: { name: 'Claude', url: q => 'https://claude.ai/new?q=' + encodeURIComponent(q), prefill: true },
    chatgpt: { name: 'ChatGPT', url: q => 'https://chatgpt.com/?q=' + encodeURIComponent(q), prefill: true },
    qwen: { name: 'Qwen', url: () => 'https://chat.qwen.ai/', prefill: false },
    deepseek: { name: 'DeepSeek', url: () => 'https://chat.deepseek.com/', prefill: false },
  };
  const aiOf = () => AI[S.settings.ai] || AI.claude;
  const plain = s => String(s == null ? '' : s).replace(/\*\*?|_{3,}/g, m => m[0] === '_' ? '___' : '').replace(/\s+\n/g, '\n').trim();
  const WTASK = { wchoice: 'выбрать перевод испанского слова', wrev: 'выбрать испанское слово по русскому переводу', waudio: 'на слух выбрать перевод слова', wtype: 'написать слово по-испански по русскому переводу', wcloze: 'вставить слово в пример', wart: 'выбрать артикль' };
  function taskInfo(it) {
    // -> { kind:'grammar'|'word', topic, task, correct, phrase }
    const u = UNITS[it.unit]; const topic = u ? (u.title + (u.titleRu ? ' (' + u.titleRu + ')' : '')) : (it.unit === 'my' ? 'Мои слова' : '');
    if (it.w) {
      const w = it.w; let task = WTASK[it.t] || 'упражнение на слово', correct = w.es + ' — ' + w.ru, phrase = '';
      if (it.t === 'wcloze') { const ex = it.clozeEx || exsOf(w)[0] || ''; const re = new RegExp(escRe(it.clozeKey || it.key), 'i'); task += ': «' + ex.replace(re, '___') + '» (подсказка: ' + w.ru + ')'; correct = (ex.match(re) || [it.key])[0]; phrase = ex; }
      else if (it.t === 'wart') { task += ': ___ ' + it.key + ' (' + w.ru + ')'; correct = it.art + ' ' + it.key; }
      else if (it.t === 'wchoice' || it.t === 'waudio') { task += ': ' + w.es + '; варианты: ' + [w].concat(it.distract || []).map(o => o.ru).join(' / '); phrase = w.ex || ''; }
      else if (it.t === 'wrev') { task += ': ' + w.ru + '; варианты: ' + [w].concat(it.distract || []).map(o => o.es).join(' / '); }
      else task += ': ' + w.ru;
      return { kind: 'word', topic, task, correct, phrase, word: w };
    }
    let task = '', correct = '', phrase = '';
    if (it.t === 'choice') { task = plain(it.q) + '\nВарианты: ' + it.o.map(plain).join(' / '); correct = it.o[it.a]; phrase = fullSentence(it.q, it.o[it.a]); }
    else if (it.t === 'input') { task = plain(it.q) + (it.hint ? ' (подсказка: ' + plain(it.hint) + ')' : ''); correct = it.a.join(' / '); phrase = fullSentence(it.q, it.a[0]); }
    else if (it.t === 'gaps') { task = plain(it.q.replace(/\[(.+?)\]/g, '___')) + (it.bank ? '\nСлова: ' + shuffle(it.q.match(/\[(.+?)\]/g).map(m => m.slice(1, -1).split('|')[0]).concat(it.extra || [])).join(', ') : ''); correct = it.q.match(/\[(.+?)\]/g).map(m => m.slice(1, -1).split('|')[0]).join(' | '); phrase = plain(it.q.replace(/\[(.+?)\]/g, (m, a) => a.split('|')[0])); }
    else if (it.t === 'tr') { task = 'Перевести на испанский: ' + plain(it.ru); correct = it.a.join(' / '); }
    else if (it.t === 'order') { task = 'Собрать фразу из слов' + (it.ru ? ' («' + plain(it.ru) + '»)' : '') + ': ' + shuffle(it.a.split(/\s+/)).join(' '); correct = it.a; phrase = it.a; }
    else if (it.t === 'conj') { const pers = Conj.PERS[it.person] || ''; task = 'Проспрягать: ' + it.verb + ' — ' + (Conj.TENSES[it.tense] || it.tense) + (pers && it.tense !== 'ger' && it.tense !== 'part' ? ', ' + pers : ''); correct = it.a[0]; }
    else if (it.t === 'match') { task = 'Соединить пары: ' + it.pairs.map(p => plain(p[0])).join(', '); correct = it.pairs.map(p => plain(p[0]) + ' — ' + plain(p[1])).join('; '); }
    return { kind: 'grammar', topic, task, correct, phrase };
  }
  function aiPrompt(it, res, given) {
    const T = taskInfo(it), verdict = res === 'ok' ? 'верно' : res === 'accent' ? 'почти верно (ошибка в ударении/ñ)' : 'неверно';
    const L = ['Я учу испанский (уровень A1–B2), родной язык — русский. Отвечай по-русски, коротко и понятно.'];
    if (T.kind === 'word') {
      L.push(`Объясни слово «${T.word.es}» (${T.word.ru}): значение и оттенки, как употребляется, частые сочетания, 3 коротких примера с переводом.` + (res !== 'ok' ? ' Я ошибся — объясни, чем моё слово отличается от правильного и как не путать.' : ''));
    } else {
      L.push('Объясни, почему правильный ответ именно такой' + (res !== 'ok' ? ' и в чём моя ошибка' : '') + '. Назови правило и дай 2–3 похожих примера с переводом.');
    }
    L.push('');
    if (T.topic) L.push('Тема: ' + T.topic);
    L.push('Задание: ' + T.task);
    if (given != null && given !== '') L.push('Мой ответ: ' + given + ' — ' + verdict);
    L.push('Правильный ответ: ' + T.correct);
    if (it.tl) L.push('Перевод фразы: ' + plain(it.tl));
    else if (T.kind === 'word' && T.phrase && exRu(T.word, T.phrase)) L.push('Пример: ' + T.phrase + ' — ' + exRu(T.word, T.phrase));
    if (it.ex && T.kind === 'grammar') L.push('Пояснение в приложении: ' + plain(it.ex));
    return L.join('\n');
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
    try { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
  }
  function askAI(it, res, given) {
    const a = aiOf(), q = aiPrompt(it, res, given);
    const w = window.open(a.url(q), '_blank', 'noopener');
    copyText(q).then(ok => toast(a.prefill ? `Открываю ${a.name}…` + (ok ? ' (вопрос также скопирован)' : '') : (ok ? `Вопрос скопирован — вставьте его в чат ${a.name}` : `Не удалось скопировать вопрос`), 3500));
    if (!w && !a.prefill) toast('Браузер заблокировал новое окно', 3000);
  }
  function afterTools(it, res, given) {
    const T = taskInfo(it), a = aiOf();
    const row = el(`<div class="aitools"></div>`);
    const tr = T.kind === 'word' && T.phrase ? exRu(T.word, T.phrase) : '';
    let tlBox = null;
    if (tr) {
      const b = el(`<button type="button" class="ghost linkbtn">🌐 Перевод фразы</button>`);
      tlBox = el(`<div class="tlrow" style="width:100%"><div class="tl" hidden>${esc(tr)}</div></div>`);
      b.onclick = () => { const d = tlBox.firstChild; d.hidden = !d.hidden; };
      row.appendChild(b);
    }
    const ask = el(`<button type="button" class="ghost linkbtn">🤖 Спросить ${esc(a.name)}</button>`);
    ask.onclick = () => askAI(it, res, given);
    row.appendChild(ask);
    if (tlBox) row.appendChild(tlBox);
    return row;
  }

  // ---------- session runner ----------
  let RUN = null; let tick = null;
  function startTimer() {
    stopTimer(); let lastT = Date.now();
    tick = setInterval(() => {
      const now = Date.now(); if (document.hidden || now - lastT > 60e3) { lastT = now; return; }
      const d = S.sessions[today()] || (S.sessions[today()] = { sec: 0, n: 0, ok: 0, upd: 0 });
      d.sec += Math.round((now - lastT) / 1000); d.upd = now; lastT = now; save();
      const t = $('#sestime'); if (t) t.textContent = fmtMin(d.sec);
    }, 5000);
  }
  function stopTimer() { if (tick) clearInterval(tick); tick = null; }
  const fmtMin = s => Math.floor(s / 60) + ' мин';

  function runQueue(queue, opts = {}) {
    RUN = { queue, i: 0, retries: {}, results: [], opts, total: queue.length, firstTry: {} };
    startTimer(); step();
  }
  function step() {
    const r = RUN; if (!r) return;
    if (r.i >= r.queue.length) return finish();
    const it = r.queue[r.i];
    const d = S.sessions[today()] || { sec: 0 };
    view.innerHTML = '';
    const head = el(`<div class="sesbar"><button class="ghost" id="quit" aria-label="Закончить">✕</button><div class="bar"><i style="width:${Math.round(100 * r.i / r.queue.length)}%"></i></div><button class="ghost" id="snd" aria-label="Озвучка" title="Озвучка вкл/выкл" style="padding:4px 8px">${S.settings.sound ? '🔊' : '🔇'}</button><span class="small mute" id="sestime">${fmtMin(d.sec)}</span></div>`);
    view.appendChild(head);
    $('#snd').onclick = () => { S.settings.sound = !S.settings.sound; save(); $('#snd').textContent = S.settings.sound ? '🔊' : '🔇'; if (!S.settings.sound) try { speechSynthesis.cancel(); } catch (e) { } toast(S.settings.sound ? 'Озвучка включена' : 'Озвучка выключена', 1200); };
    $('#quit').onclick = () => { if (confirm('Закончить занятие? Результаты сохранятся.')) finish(true); };
    const c = el('<div class="card"></div>'); view.appendChild(c);
    if (/^w(choice|rev|type|audio|cloze|art)$/.test(it.t)) c.dataset.noru = '1';
    const actions = el('<div class="row sticky-actions" style="justify-content:flex-end"></div>');
    const next = el('<button class="pri" id="next">Проверить</button>');
    let answered = false;
    const onDone = (res, given) => {
      answered = true; delete c.dataset.noru;
      if (res !== 'intro') { record(it, res); try { c.appendChild(afterTools(it, res, given)); } catch (e) { console.warn(e); } }
      next.textContent = 'Дальше'; next.disabled = false; next.focus();
    };
    const ren = R[it.t]; if (!ren) { r.i++; return step(); }
    const node = ren(it, onDone); c.appendChild(node);
    if (it.tl && !node.isIntro) {
      const tb = el(`<div class="tlrow"><button class="ghost linkbtn" type="button">🌐 Перевод фразы</button><div class="tl" hidden>${md(it.tl)}</div></div>`);
      const q = node.querySelector('.q'); (q && q.parentNode === node ? q : node.firstChild).after(tb);
      tb.querySelector('button').onclick = () => { const d = tb.querySelector('.tl'); d.hidden = !d.hidden; };
    }
    if (node.isIntro) next.textContent = it.t === 'theory' ? 'Понятно, к упражнениям' : it.t === 'vintro' ? 'К вопросам' : 'Запомнил(а)';
    else if (!node.submit) { next.textContent = 'Дальше'; next.disabled = true; }
    next.onclick = () => {
      if (!answered) { if (node.submit) node.submit(); if (it.t === 'theory' || it.t === 'wintro' || it.t === 'vintro') { r.i++; step(); } return; }
      r.i++; step();
    };
    actions.appendChild(next); view.appendChild(actions);
    if (node.focusEl && !matchMedia('(pointer:coarse)').matches) setTimeout(() => node.focusEl.focus(), 50);
    window.scrollTo(0, 0);
  }
  // ---------- трудные слова: ошибка где угодно → в список; 3 верных ответа подряд → из списка ----------
  const HARD_STREAK = 3;
  function pruneHard() { const H = S.hard = S.hard || {}, old = Date.now() - 60 * DAY; for (const k in H) if (H[k].n < 0 && H[k].upd < old) delete H[k]; return H; }
  const hardList = () => Object.entries(S.hard || {}).filter(([k, v]) => v.n >= 0).map(([cid, v]) => Object.assign({ cid }, v));
  function hardMark(it, res) {
    if (!it.w || !/^w:/.test(it.cid) || res === 'intro') return;
    const H = S.hard = S.hard || {}, now = Date.now(), cur = H[it.cid];
    if (res === 'bad') H[it.cid] = { n: 0, es: it.w.es, ru: it.w.ru || '', upd: now };
    else if (cur && cur.n >= 0) { cur.n++; cur.upd = now; if (cur.n >= HARD_STREAK) { H[it.cid] = { n: -1, upd: now }; toast('«' + it.w.es + '» убрано из трудных слов', 1500); } }
  }
  function record(it, res) {
    const r = RUN; const first = !(it.cid in r.firstTry);
    if (first) r.firstTry[it.cid] = res;
    if (first) { try { hardMark(it, res); } catch (e) { } }
    r.results.push({ it, res, first });
    if (r.opts.test || r.opts.practice) return; // test/practice: no SRS changes, just score
    if (it.noGrade) { if (res === 'bad') { const n = r.retries[it.cid] = (r.retries[it.cid] || 0) + 1; if (n <= 1) r.queue.splice(Math.min(r.queue.length, r.i + 3), 0, it); } return; }
    if (first && !it.noSrs) grade(it.cid, res === 'ok' ? 4 : res === 'accent' ? 3 : 1, it.t);
    if (it.noSrs && first) { grade(it.cid, res === 'ok' ? 4 : res === 'accent' ? 3 : 2, 'drill'); }
    if (res === 'bad') {
      const n = r.retries[it.cid] = (r.retries[it.cid] || 0) + 1;
      if (n <= 2) { const pos = Math.min(r.queue.length, r.i + 3 + (Math.random() * 3 | 0)); r.queue.splice(pos, 0, it.t.startsWith('w') ? Object.assign({}, it, { t: 'wrev' }) : it); }
    }
  }
  function finish(early) {
    stopTimer();
    const r = RUN; RUN = null; if (!r) return go('home');
    const firsts = r.results.filter(x => x.first);
    const ok = firsts.filter(x => x.res !== 'bad').length;
    const pct = firsts.length ? Math.round(100 * ok / firsts.length) : 0;
    if (r.opts.test && !early) {
      const id = r.opts.test; const ls = lessonState(id);
      ls.test = Math.max(ls.test || 0, pct);
      if (pct >= 80) { ls.done = 1; }
      ls.upd = Date.now(); save();
    }
    if (r.opts.onFinish) r.opts.onFinish();
    const mistakes = r.results.filter(x => x.first && x.res === 'bad');
    view.innerHTML = '';
    view.appendChild(el(`<div class="card" style="text-align:center">
      <div class="big">${r.opts.cp ? (pct >= 80 && !early ? esc(r.opts.cp) + ' пройдена' : esc(r.opts.cp) + ': ' + pct + '%') : r.opts.test ? (pct >= 80 && !early ? 'Проверочная пройдена' : 'Проверочная: ' + pct + '%') : early ? 'Занятие прервано' : '¡Muy bien! Занятие окончено'}</div>
      <p class="mute">Ответов: ${firsts.length} · верно с первой попытки: ${pct}%</p>
      ${r.opts.test && pct < 80 && !early ? (r.opts.cp ? '<p>Нужно 80%. Повторите темы с ошибками и попробуйте ещё раз.</p>' : '<p>Нужно 80%. Повторите теорию и попробуйте ещё раз.</p>') : ''}
    </div>`));
    if (mistakes.length) {
      const m = el(`<div class="card"><b>Ошибки</b></div>`);
      mistakes.slice(0, 20).forEach(x => m.appendChild(el(`<div class="small" style="padding:6px 0;border-bottom:1px solid var(--line)">${describe(x.it)}</div>`)));
      view.appendChild(m);
    }
    if (r.opts.cp && mistakes.length) {
      const ids = [...new Set(mistakes.map(x => x.it.unit).filter(id => UNITS[id]))];
      view.appendChild(el(`<div class="card"><b>Повторить темы</b><div class="row" style="margin-top:8px;flex-wrap:wrap">${ids.map(id => `<button class="small" data-go="unit" data-arg="${id}">${esc(UNITS[id].title)}</button>`).join('')}</div></div>`));
    }
    const ready = [currentUnit('grammar'), currentUnit('vocab')].filter(u => u && !r.opts.test && cache[u.id] && unitProgress(u) >= 88);
    const pcp = !r.opts.cp ? pendingCheckpoint() : null;
    view.appendChild(el(`<div class="row">${pcp ? `<button data-cp="${pcp.id}">${esc(pcp.title)}</button>` : ''}${ready.map(u => `<button data-test="${u.id}">Проверочная: ${esc(u.title)}</button>`).join('')}<button class="pri" data-go="home">На главную</button></div>`));
    syncSoon();
  }
  function describe(it) {
    if (it.w) return `${esc(it.w.es)} — ${esc(it.w.ru)}`;
    if (it.t === 'conj') return `${esc(it.verb)} · ${Conj.TENSES[it.tense]} · ${Conj.PERS[it.person]} → <b>${esc(it.a[0])}</b>`;
    if (it.t === 'choice') return md(fullSentence(it.q, it.o[it.a]) || it.q + ' → ' + it.o[it.a]);
    if (it.t === 'input') return md(fullSentence(it.q, it.a[0]) || it.q + ' → ' + it.a[0]);
    if (it.t === 'tr') return md(it.ru) + ' → <b>' + esc(it.a[0]) + '</b>';
    if (it.t === 'order') return esc(it.a);
    if (it.t === 'gaps') return md(it.q.replace(/\[(.+?)\]/g, (m, a) => '**' + a.split('|')[0] + '**'));
    return esc(it.cid);
  }

  // ---------- daily session builder ----------
  function unitsOf(kind) { return COURSE.units.filter(u => u.kind === kind); }
  function startIdx() { const i = COURSE.units.findIndex(u => u.level === S.settings.startLevel); return Math.max(0, i); }
  function currentUnit(kind) {
    const p = S.pointer[kind];
    if (p && UNITS[p] && !lessonState(p).done) return UNITS[p];
    const st = startIdx();
    // для B2 слов нет — тогда продолжаем лексику с первой непройденной темы
    return unitsOf(kind).find(u => u.idx >= st && !lessonState(u.id).done) || (kind === 'vocab' ? unitsOf(kind).find(u => !lessonState(u.id).done) : null) || null;
  }
  async function buildSession(minutes) {
    const budget = minutes * 60; let used = 0; const q = [];
    const cost = { theory: 120, wintro: 8, choice: 15, input: 20, tr: 30, order: 25, gaps: 40, match: 35, conj: 15 };
    const c = it => cost[it.t] || 14;
    // 1. reviews
    const due = dueCards();
    const reviewCap = budget * (due.length > 40 ? 0.7 : 0.5);
    const reviewIt = [];
    for (const cd of due) {
      if (used >= reviewCap) break;
      const its = await itemsForCard(cd.id); if (!its.length) continue;
      its.forEach(it => { reviewIt.push(it); used += c(it); });
    }
    // 2. grammar
    const gU = currentUnit('grammar'); const newG = [];
    if (gU && used < budget) {
      const L = await unitData(gU.id); const ls = lessonState(gU.id);
      if (!ls.theory) { newG.push({ t: 'theory', L, cid: 'theory:' + L.id }); used += cost.theory; }
      const fresh = lessonItems(L).filter(it => !card(it.cid));
      for (const it of fresh.slice(0, S.settings.newItems)) { if (used > budget * 0.8) break; newG.push(it); used += c(it); }
      if (L.drills && ls.theory) drillItems(L, 3).forEach(it => { newG.push(it); used += c(it); });
    }
    // 3. vocab (сначала «Мои слова»)
    const newV = [];
    const myFresh = (S.myWords || []).filter(w => !card('w:my:' + wordKey(w))).slice(0, S.settings.newWords);
    if (myFresh.length) {
      const MY = await unitData('my');
      myFresh.forEach(w => { newV.push({ t: 'wintro', w, cid: 'intro:my:' + wordKey(w), unit: 'my' }); used += cost.wintro; });
      myFresh.forEach(w => { const it = wordItems(MY, w); it.t = MY.words.length >= 4 ? 'wchoice' : 'wtype'; newV.push(it); used += c(it); });
    }
    const vU = currentUnit('vocab');
    if (vU && used < budget) {
      const V = await unitData(vU.id);
      const fresh = V.words.filter(w => !card('w:' + V.id + ':' + wordKey(w)));
      const n = Math.max(0, Math.min(S.settings.newWords - myFresh.length, fresh.length));
      const intro = fresh.slice(0, n);
      intro.forEach(w => { newV.push({ t: 'wintro', w, cid: 'intro:' + V.id + ':' + wordKey(w), unit: V.id }); used += cost.wintro; });
      intro.forEach(w => { const it = wordItems(V, w); it.t = 'wchoice'; newV.push(it); used += c(it); });
    }
    // 4. частотные глаголы: новые по порядку частотности
    if (S.settings.verbsDaily && verbPool().length && (S.settings.myTenses || []).length) {
      const fresh = verbPool().filter(x => !card('vb:' + x.v)).slice(0, S.settings.verbsNew || 5);
      fresh.forEach((x, i) => { if (i > 0 && used > budget * 1.15) return; newG.push({ t: 'vintro', vb: x, cid: 'vintro:' + x.v }); used += 20; verbCardItems(x.v, 2).forEach(it => { newG.push(it); used += c(it); }); });
    }
    // 5. мои глаголы
    if (S.settings.verbsDaily && (S.settings.verbsPerDay ?? 5) > 0 && (S.settings.myVerbs || []).length && (S.settings.myTenses || []).length) {
      myVerbItems(S.settings.verbsPerDay ?? 5).forEach(it => { newG.push(it); used += c(it); });
    }
    // order: theory first, then interleave
    const out = [];
    const th = newG.filter(x => x.t === 'theory'); th.forEach(x => out.push(x));
    const rest = { r: shuffle(reviewIt), g: newG.filter(x => x.t !== 'theory'), v: [] };
    // vocab: intro blocks of 5 followed by their quiz
    const intros = newV.filter(x => x.t === 'wintro'), quiz = newV.filter(x => x.t !== 'wintro');
    for (let i = 0; i < intros.length; i += 5) { rest.v.push(...intros.slice(i, i + 5)); rest.v.push(...shuffle(quiz.slice(i, i + 5))); }
    const blocks = [];
    // review first chunk, then grammar, vocab, rest of review
    const r1 = rest.r.splice(0, Math.ceil(rest.r.length / 2));
    blocks.push(r1, rest.g, rest.v, rest.r);
    blocks.forEach(b => out.push(...b));
    return { queue: out, gU, vU };
  }
  async function itemsForCard(id) {
    const [t, uid, ...k] = id.split(':'); const key = k.join(':');
    if (t === 'vb') return verbCardItems(uid, 2);
    if (!UNITS[uid] && uid !== 'my') return [];
    const D = await unitData(uid);
    if (t === 'w') { const w = D.words.find(w => wordKey(w) === key); return w ? [wordItems(D, w)] : []; }
    if (t === 'i') { const it = lessonItems(D)[+key]; return it ? [it] : []; }
    if (t === 'd') return drillItems(D, 3);
    return [];
  }

  function applyFont() { const f = (S.settings.font || 100) / 100; document.documentElement.style.setProperty('--fs', f); }
  applyFont();

  // ---------- screens ----------
  const screens = {};
  async function go(name, arg) {
    if (RUN && !confirm('Прервать занятие?')) return;
    if (RUN) finish(true);
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === (name === 'drill' ? 'verbs' : name)));
    if (typeof screens[name] !== 'function') { // старая версия кода в кэше — один раз перезагружаемся
      if (!sessionStorage.getItem('espReload')) { sessionStorage.setItem('espReload', '1'); location.reload(); return; }
      name = 'home';
    }
    sessionStorage.removeItem('espReload');
    view.innerHTML = '<p class="mute">Загрузка…</p>';
    try { await screens[name](arg); } catch (e) { console.error(e); view.innerHTML = `<div class="fb bad">Ошибка: ${esc(e.message)}</div>`; }
    window.scrollTo(0, 0);
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { e.preventDefault(); go(b.dataset.go, b.dataset.arg); } });

  function dayStat(key) {
    const m = S.sessions[key] || { sec: 0, n: 0, ok: 0 };
    const o = (S.remoteSessions || {})[key] || [];
    return { sec: (m.sec || 0) + o.reduce((a, x) => a + x.sec, 0), n: (m.n || 0) + o.reduce((a, x) => a + x.n, 0), ok: (m.ok || 0) + o.reduce((a, x) => a + x.ok, 0) };
  }
  function streak() {
    let n = 0; const d = new Date();
    if (!dayStat(today(d)).n) d.setDate(d.getDate() - 1);
    while (dayStat(today(d)).n) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function unitProgress(u) {
    const ls = lessonState(u.id);
    if (ls.done) return 100;
    const C = cache[u.id];
    if (!C) return ls.theory ? 10 : 0;
    const total = u.kind === 'vocab' ? C.words.length : (C.exercises || []).length;
    const seen = u.kind === 'vocab' ? C.words.filter(w => card('w:' + u.id + ':' + wordKey(w))).length : lessonItems(C).filter(it => card(it.cid)).length;
    return total ? Math.round(90 * seen / total) : 0;
  }

  screens.home = async () => {
    const d = dayStat(today());
    const goal = S.settings.minutes * 60;
    const gU = currentUnit('grammar'), vU = currentUnit('vocab');
    if (gU) await unitData(gU.id); if (vU) await unitData(vU.id);
    const due = dueCards().length;
    const pcp = pendingCheckpoint();
    view.innerHTML = `${pcp ? cpCard(pcp) : ''}
      <div class="card">
        <div class="row" style="justify-content:space-between"><div><div class="mute small">Сегодня</div><div class="big">${fmtMin(d.sec)} из ${S.settings.minutes}</div></div>
        <div style="text-align:right"><div class="mute small">Серия</div><div class="big">${streak()} дн.</div></div></div>
        <div class="bar" style="margin:10px 0"><i style="width:${Math.min(100, Math.round(100 * d.sec / goal))}%"></i></div>
        <div class="small mute">К повторению: ${due} · ответов сегодня: ${d.n || 0}${hardList().length ? ` · <a href="#" data-go="words" style="color:inherit">трудных слов: ${hardList().length}</a>` : ''}</div>
        <div class="row" style="margin-top:14px"><button class="pri" id="start" style="flex:1">${d.sec >= goal ? 'Ещё занятие' : 'Начать занятие'} (~${S.settings.minutes} мин)</button></div>
        <div class="row" style="margin-top:8px"><button id="quick" style="flex:1">Быстрое: 5 мин</button>${due ? '<button id="rev" style="flex:1">Только повторение</button>' : ''}</div>
      </div>
      ${gU ? unitCard(gU, 'Грамматика') : '<div class="card">Вся грамматика пройдена 🎉</div>'}
      ${vU ? unitCard(vU, 'Слова') : '<div class="card">Все темы лексики пройдены 🎉</div>'}
    `;
    $('#start').onclick = () => startDaily(S.settings.minutes);
    $('#quick').onclick = () => startDaily(5);
    const rv = $('#rev'); if (rv) rv.onclick = async () => { const items = []; for (const c of dueCards().slice(0, 40)) items.push(...await itemsForCard(c.id)); runQueue(shuffle(items)); };
  };
  function unitCard(u, label) {
    const p = unitProgress(u), ls = lessonState(u.id);
    return `<div class="card"><div class="row" style="justify-content:space-between"><span class="lvl">${label} · ${u.level}</span><span class="small mute">${p}%</span></div>
      <div style="font-weight:600;margin-top:4px">${esc(u.title)}</div><div class="mute small">${esc(u.titleRu || '')}</div>
      <div class="bar" style="margin:10px 0"><i style="width:${p}%"></i></div>
      <div class="row"><button data-go="unit" data-arg="${u.id}">Открыть</button>${p >= 85 || (u.kind === 'grammar' && ls.theory) ? `<button data-test="${u.id}">Проверочная</button>` : ''}</div></div>`;
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-test]'); if (b) { e.preventDefault(); startTest(b.dataset.test); } });
  async function startDaily(min) {
    const { queue } = await buildSession(min);
    if (!queue.length) { toast('Сегодня нечего повторять, и новых уроков нет'); return; }
    runQueue(queue);
  }
  async function startTest(id) {
    const u = id === 'my' ? { kind: 'vocab' } : UNITS[id]; const D = await unitData(id); let items;
    if (u.kind === 'vocab') items = shuffle(D.words).slice(0, 15).map(w => wordItems(D, w, 'test'));
    else items = shuffle(testItems(D)).concat(D.drills ? drillItems(D, 3).map(x => Object.assign(x, { noSrs: 1 })) : []);
    if (!items.length) { toast('Для этого урока нет проверочной'); return; }
    runQueue(items, { test: id });
  }

  // ---------- контрольные: каждые N разделов курса внутри уровня ----------
  const cpN = () => S.settings.cpEvery ?? 6;
  function checkpoints() {
    const N = cpN(); if (!N) return [];
    const out = [];
    LEVELS.forEach(lv => {
      const us = COURSE.units.filter(u => u.level === lv); let num = 0;
      for (let i = 0; i < us.length; i += N) {
        const blk = us.slice(i, i + N); const last = out[out.length - 1];
        if (blk.length < Math.max(2, Math.ceil(N / 2)) && last && last.level === lv) { last.units.push(...blk); continue; }
        out.push({ level: lv, num: ++num, units: blk });
      }
    });
    out.forEach(c => {
      c.id = 'cp:' + c.units[0].id + ':' + c.units[c.units.length - 1].id;
      c.title = 'Контрольная ' + c.level + '-' + c.num;
      c.passed = c.units.filter(u => (S.lessons[u.id] || {}).done).length;
      c.ready = c.passed === c.units.length;
      c.st = S.lessons[c.id] || {};
    });
    return out;
  }
  function pendingCheckpoint() {
    const st = LEVELS.indexOf(S.settings.startLevel);
    return checkpoints().find(c => LEVELS.indexOf(c.level) >= st && c.ready && !c.st.done) || null;
  }
  const cpTopics = c => c.units.map(u => esc(u.title)).join(' · ');
  function cpCard(c) {
    return `<div class="card" style="border-color:var(--acc,#e66)"><div class="row" style="justify-content:space-between"><span class="lvl">Контрольная</span>${c.st.test ? `<span class="small mute">лучший результат ${c.st.test}%</span>` : ''}</div>
      <div style="font-weight:600;margin-top:4px">${esc(c.title)}: ${c.units.length} тем</div><div class="small mute" style="margin-top:4px">${cpTopics(c)}</div>
      <div class="row" style="margin-top:10px"><button class="pri" data-cp="${c.id}">Пройти контрольную</button></div></div>`;
  }
  async function startCheckpoint(id) {
    const c = checkpoints().find(x => x.id === id); if (!c) return;
    if (!c.ready && !confirm(`Пройдено ${c.passed} из ${c.units.length} тем этого блока. Начать контрольную всё равно?`)) return;
    const g = c.units.filter(u => u.kind === 'grammar'), v = c.units.filter(u => u.kind === 'vocab'); const items = [];
    const perG = g.length ? Math.max(2, Math.ceil(14 / g.length)) : 0, perV = v.length ? Math.max(2, Math.ceil(10 / v.length)) : 0;
    for (const u of g) { const D = await unitData(u.id); items.push(...shuffle(testItems(D)).slice(0, perG)); if (D.drills) items.push(...drillItems(D, 1).map(x => Object.assign(x, { noSrs: 1 }))); }
    for (const u of v) { const D = await unitData(u.id); items.push(...shuffle(D.words).slice(0, perV).map(w => wordItems(D, w, 'test'))); }
    if (!items.length) { toast('Нет заданий для контрольной'); return; }
    runQueue(shuffle(items), { test: id, cp: c.title });
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-cp]'); if (b) { e.preventDefault(); startCheckpoint(b.dataset.cp); } });

  screens.course = async () => {
    const my = S.myWords || [];
    const myCard = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Мои слова</h2><span class="small mute">${my.length}</span></div>${my.length ? `<div class="row" style="margin-top:8px"><button data-go="unit" data-arg="my">Открыть</button>${my.length >= 4 ? '<button data-test="my">Проверочная</button>' : ''}</div>` : '<div class="small mute" style="margin-top:6px">Выделите любое испанское слово в приложении и нажмите «📖», чтобы найти его в словаре и добавить сюда.</div>'}</div>`;
    const parts = LEVELS.map(lv => {
      const us = COURSE.units.filter(u => u.level === lv);
      const done = us.filter(u => lessonState(u.id).done).length;
      return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${lv}</h2><span class="small mute">${done} / ${us.length}</span></div>
        ${['grammar', 'vocab'].map(k => { const list = us.filter(u => u.kind === k); if (!list.length) return ''; return `<details ${lv === S.settings.startLevel ? 'open' : ''}><summary style="margin:10px 0" class="mute">${k === 'grammar' ? 'Грамматика' : 'Лексика'} (${list.length})</summary>${list.map(u => { const ls = lessonState(u.id); const cur = currentUnit(k) === u; return `<div class="unit" data-go="unit" data-arg="${u.id}"><div class="t"><b>${esc(u.title)}</b><div class="small mute">${esc(u.titleRu || '')}</div></div>${ls.done ? `<span class="pill ok">${ls.test || 100}%</span>` : cur ? '<span class="pill">сейчас</span>' : ls.theory || ls.test ? '<span class="pill grey">начат</span>' : ''}</div>`; }).join('')}</details>`; }).join('')}
        ${(() => { const cps = checkpoints().filter(c => c.level === lv); if (!cps.length) return ''; return `<details><summary style="margin:10px 0" class="mute">Контрольные (${cps.length}) · каждые ${cpN()} разделов</summary>${cps.map(c => `<div class="unit" style="cursor:default"><div class="t"><b>${esc(c.title)}</b><div class="small mute">тем пройдено ${c.passed} из ${c.units.length}: ${cpTopics(c)}</div></div>${c.st.done ? `<span class="pill ok">${c.st.test}%</span>` : c.st.test ? `<span class="pill grey">${c.st.test}%</span>` : ''}<button class="small" data-cp="${c.id}">${c.st.done ? 'Ещё раз' : 'Пройти'}</button></div>`).join('')}</details>`; })()}
      </div>`;
    });
    view.innerHTML = myCard + parts.join('');
  };

  screens.unit = async (id) => {
    if (id === 'my') return myScreen();
    const u = UNITS[id]; const D = await unitData(id); const ls = lessonState(id);
    let body = '';
    if (u.kind === 'grammar') body = `<div class="theory">${theoryHtml(D)}</div>`;
    else body = `<div>${D.words.map(w => { const c = card('w:' + id + ':' + wordKey(w)); return `<div class="unit" style="cursor:default"><div class="t"><b>${esc(w.es)}</b> ${spk(w.es)}<div class="small mute">${esc(w.ru)}</div>${exsOf(w).map(x => `<div class="small tapwords" style="margin-top:2px"><i>${exLine(w, x)}</i></div>`).join('')}</div>${c ? `<span class="pill ${c.reps >= 3 ? 'ok' : 'grey'}">${c.reps >= 3 ? 'знаю' : 'учу'}</span>` : ''}</div>`; }).join('')}</div>`;
    view.innerHTML = `<div class="card"><span class="lvl">${u.level} · ${u.kind === 'grammar' ? 'грамматика' : 'лексика'}</span><h2 style="margin:4px 0 0">${esc(u.title)}</h2><div class="mute">${esc(u.titleRu || '')}</div>
      <div class="row" style="margin-top:12px">
        <button class="pri" id="learn">${currentUnit(u.kind) === u ? 'Это текущий урок' : 'Учить этот урок'}</button>
        <button id="practice">Упражнения</button><button data-test="${id}">Проверочная${ls.test ? ' (' + ls.test + '%)' : ''}</button>
        ${ls.done ? '<button id="undone" class="ghost small">Вернуть в работу</button>' : '<button id="skip" class="ghost small">Отметить как пройденный</button>'}
      </div></div><div class="card">${body}</div>`;
    $('#learn').onclick = () => { S.pointer[u.kind] = id; ls.done = 0; touchLesson(id); toast('Урок поставлен текущим'); go('home'); };
    $('#practice').onclick = () => {
      let items = u.kind === 'grammar' ? shuffle(lessonItems(D)).slice(0, 12).concat(drillItems(D, 4)) : shuffle(D.words).slice(0, 12).map(w => wordItems(D, w, 'test'));
      runQueue(items, { practice: 1 });
    };
    const sk = $('#skip'); if (sk) sk.onclick = () => { ls.done = 1; ls.test = ls.test || 0; touchLesson(id); go('unit', id); };
    const ud = $('#undone'); if (ud) ud.onclick = () => { ls.done = 0; touchLesson(id); go('unit', id); };
  };

  const VERB_RE = /^[a-záéíóúñü]+(ar|er|ir|ír)(se)?$/;
  function myVerbItems(n) {
    const st = S.settings;
    const seen = new Set(), out = [];
    const pool = drillItems({ id: 'myverbs', drills: [{ tenses: st.myTenses, verbs: st.myVerbs }] }, n * 4);
    for (const x of pool) { const id = x.verb + ':' + x.tense + ':' + x.person; if (seen.has(id)) continue; seen.add(id); out.push(Object.assign(x, { cid: 'mv:' + id, noSrs: 0, noGrade: 1 })); if (out.length >= n) break; }
    return out;
  }
  // ---------- тренажёр слов ----------
  function wordTrainerHtml() {
    const wt = JSON.parse(localStorage.getItem('espB1.wt') || '{"src":"studied","mode":"mix","n":20}');
    const vocab = COURSE.units.filter(u => u.kind === 'vocab');
    const srcOpts = [['studied', 'Слова, которые я учу'], ['hard', 'Трудные слова (' + hardList().length + ')'], ['my', 'Мои слова (' + (S.myWords || []).length + ')'], ['A1', 'Уровень A1'], ['A2', 'Уровень A2'], ['B1', 'Уровень B1'], ['B2', 'Уровень B2'], ['all', 'Все слова курса']].concat(vocab.map(u => ['u:' + u.id, u.level + ' · ' + u.title]));
    const modes = [['mix', 'Смешанный'], ['wchoice', 'Испанский → русский'], ['wrev', 'Русский → испанский'], ['wtype', 'Написание'], ['wcloze', 'Примеры: слово в предложении']].concat(S.settings.sound ? [['waudio', 'На слух']] : []);
    return `<div class="card"><h2 style="margin-top:0">Тренажёр слов</h2>
      <label>Слова <select id="wtsrc">${srcOpts.map(([v, l]) => `<option value="${esc(v)}" ${wt.src === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Режим <select id="wtmode">${modes.map(([v, l]) => `<option value="${v}" ${wt.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Вопросов <select id="wtn" style="width:auto">${[10, 20, 40].map(n => `<option ${n === wt.n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <div class="row" style="margin-top:10px"><button class="pri" id="wtgo">Начать</button></div>
      <div id="wterr" class="small" style="color:var(--bad);min-height:18px"></div>
      <div class="small mute">Тренировка не сдвигает расписание повторений — это дополнительная практика. Слова, в которых вы ошиблись (здесь или в занятиях), попадают в «Трудные слова» и уходят оттуда после ${HARD_STREAK} верных ответов подряд.</div></div>
      ${(() => { const H = hardList().sort((a, b) => b.upd - a.upd); if (!H.length) return ''; return `<div class="card"><details><summary><b>Трудные слова</b> <span class="small mute">${H.length}</span></summary>${H.map(h => `<div class="unit" style="cursor:default"><div class="t"><b>${esc(h.es)}</b> ${spk(h.es)}<div class="small mute">${esc(h.ru)}</div></div><span class="pill grey" title="верных ответов подряд">${h.n}/${HARD_STREAK}</span><button class="ghost small" data-hdel="${esc(h.cid)}" aria-label="Убрать">✕</button></div>`).join('')}</details></div>`; })()}`;
  }
  function bindWordTrainer() {
    const save2 = () => localStorage.setItem('espB1.wt', JSON.stringify({ src: $('#wtsrc').value, mode: $('#wtmode').value, n: +$('#wtn').value }));
    ['#wtsrc', '#wtmode', '#wtn'].forEach(q => $(q).onchange = () => { save2(); $('#wterr').textContent = ''; });
    view.querySelectorAll('[data-hdel]').forEach(b => b.onclick = () => { S.hard[b.dataset.hdel] = { n: -1, upd: Date.now() }; save(); syncSoon(); b.closest('.unit').remove(); });
    $('#wtgo').onclick = async () => {
      save2();
      const src = $('#wtsrc').value, mode = $('#wtmode').value, n = +$('#wtn').value;
      $('#wterr').style.color = 'var(--mute)'; $('#wterr').textContent = 'Подбираю слова…';
      let units = [];
      if (src === 'hard') units = [...new Set(hardList().map(h => h.cid.split(':')[1]))].filter(id => id === 'my' || UNITS[id]);
      else if (src === 'my') units = ['my'];
      else if (src.startsWith('u:')) units = [src.slice(2)];
      else if (['A1', 'A2', 'B1', 'B2'].includes(src)) units = COURSE.units.filter(u => u.kind === 'vocab' && u.level === src).map(u => u.id);
      else units = COURSE.units.filter(u => u.kind === 'vocab').map(u => u.id).concat(['my']);
      if (src === 'studied') { // только темы, где есть карточки слов — не грузим остальные
        const has = new Set(Object.keys(S.cards).filter(k => k.startsWith('w:')).map(k => k.split(':')[1]));
        units = units.filter(id => has.has(id));
      }
      const Ds = await Promise.all(units.map(id => unitData(id).catch(() => null))); // параллельно, а не по одной
      const pairs = [];
      for (const D of Ds) {
        if (!D) continue;
        for (const w of D.words) {
          if (src === 'studied' && !card('w:' + D.id + ':' + wordKey(w))) continue;
          if (src === 'hard' && !((S.hard || {})['w:' + D.id + ':' + wordKey(w)] || {}).es) continue;
          pairs.push([D, w]);
        }
      }
      const items = []; // задания строим только для нужного числа слов
      for (const [D, w] of shuffle(pairs)) {
        const it = wordItems(D, w, 'test', mode === 'mix' ? null : mode);
        if (mode === 'mix' || it.t === mode) items.push(it);
        if (items.length >= n) break;
      }
      $('#wterr').style.color = 'var(--bad)';
      if (!items.length) { $('#wterr').textContent = src === 'hard' ? 'Трудных слов пока нет — сюда попадают слова, в которых вы ошиблись.' : src === 'studied' ? 'Пока нет изучаемых слов — выберите тему или уровень.' : mode === 'wcloze' ? 'Для этих слов нет примеров.' : 'Нет слов для тренировки.'; return; }
      runQueue(items.map(it => Object.assign(it, { noGrade: 1 })), { practice: 1 });
    };
  }
  screens.words = async () => {
    view.innerHTML = wordTrainerHtml();
    bindWordTrainer();
    for (const h of HOOKS.drill) await h(view);
  };
  screens.drill = () => screens.verbs();
  screens.verbs = async () => {
    const T = ['pres', 'indef', 'imperf', 'perf', 'fut', 'cond', 'subj', 'imp', 'impneg', 'plus', 'ger', 'part', 'subjimp', 'subjperf', 'subjplus', 'futperf', 'condperf'];
    const sets = COURSE.verbSets || {};
    const names = COURSE.verbSetNames || {};
    const st = S.settings;
    const touch = () => { st.verbsUpd = Date.now(); save(); syncSoon(); };
    const render = () => {
      const mv = st.myVerbs || [];
      const pool = verbPool(); const PN = st.verbPool || 0;
      const learned = pool.filter(x => { const c = card('vb:' + x.v); return c && c.reps >= 3; }).length;
      const started = pool.filter(x => card('vb:' + x.v)).length;
      const PRESETS = { base: ['pres', 'indef', 'perf'], main: ['pres', 'indef', 'imperf', 'perf', 'fut', 'imp'], all: T.slice() };
      view.innerHTML = `<div class="card"><h2 style="margin-top:0">Частотные глаголы</h2>
        <div class="small mute">${VERBS.length} самых употребительных глаголов испанского с переводом. Выберите объём — новые глаголы будут добавляться в ежедневное занятие по порядку частотности, изученные повторяются по интервальной системе.</div>
        <label>Учить <select id="vpool" style="width:auto">${[[0, 'выкл'], [100, 'топ-100'], [300, 'топ-300'], [500, 'топ-500'], [9999, 'все ' + VERBS.length]].map(([n, l]) => `<option value="${n}" ${n === PN ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${pool.length ? `<div class="small mute">Начато: ${started} · выучено: ${learned} из ${pool.length}</div><div class="bar" style="margin:6px 0 4px"><i style="width:${Math.round(100 * learned / pool.length)}%"></i></div>` : ''}
        <label>Новых глаголов в занятие <select id="vnew" style="width:auto">${[3, 5, 8, 10, 15].map(n => `<option ${n === (st.verbsNew || 5) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <div class="mute small" style="margin-top:12px">Времена (для частотных и «моих» глаголов)</div>
        <div class="row" style="margin:6px 0"><button class="chip" data-pre="base">Базовые: 3</button><button class="chip" data-pre="main">Самые нужные: 6</button><button class="chip" data-pre="all">Все</button></div>
        <div id="tt" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:6px;margin-top:6px">${T.map(t => `<label class="chip" style="border:1px solid var(--line);display:flex;gap:6px;align-items:center;margin:0;font-size:14px"><input type="checkbox" value="${t}" ${(st.myTenses || []).includes(t) ? 'checked' : ''} style="width:auto"> ${Conj.TENSES[t]}</label>`).join('')}</div>
        <label class="row" style="margin-top:12px;gap:8px"><input type="checkbox" id="daily" ${st.verbsDaily ? 'checked' : ''} style="width:auto"> Включать глаголы в ежедневное занятие</label>
        <div class="row" style="margin-top:12px"><button class="pri" id="gofreq">Тренировка: 20 вопросов</button><button id="vlist">Список глаголов</button></div>
        <div id="ferr" class="small" style="color:var(--bad);min-height:18px"></div><div id="vtable"></div></div>
        <div class="card"><h2 style="margin-top:0">Мои глаголы</h2>
        <div class="small mute">Свой список — дополнительно к частотным. Времена — те же, что выбраны выше.</div>
        <div id="chips" style="margin:10px 0">${mv.length ? mv.map((v, i) => `<span class="chip" style="display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line);background:var(--card)">${esc(v)}<button class="ghost" data-rm="${i}" aria-label="Убрать ${esc(v)}" style="padding:0 4px">✕</button></span>`).join('') : '<span class="small mute">Список пуст — добавьте глаголы ниже.</span>'}</div>
        <div class="row"><input type="text" id="addv" placeholder="напр. volver, pedir, salir" autocapitalize="off" spellcheck="false" style="flex:1"><button id="addbtn">Добавить</button></div>
        <div id="verr" class="small" style="color:var(--bad);min-height:18px"></div>
        <div class="mute small">или готовый набор</div><select id="vs">${Object.keys(sets).map(k => `<option value="${k}">${esc(names[k] || k)} (${sets[k].length})</option>`).join('')}</select><div class="row" style="margin-top:8px"><button id="addset">Добавить набор</button>${mv.length ? '<button id="clr" class="ghost" style="color:var(--bad)">Очистить список</button>' : ''}</div>
        <label style="margin-top:10px">Вопросов по моим глаголам за занятие <select id="vpd" style="width:auto">${[0, 3, 5, 8, 10].map(n => `<option ${n === (st.verbsPerDay ?? 5) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <div class="row" style="margin-top:12px"><button class="pri" id="go">Тренировка: 20 вопросов</button></div>
        <div id="err" class="small" style="color:var(--bad);min-height:18px"></div></div>
        <div class="card"><div class="mute small">Таблица спряжения</div><div class="row"><input type="text" id="cv" placeholder="глагол, напр. volver" autocapitalize="off" style="flex:1"><select id="ct" style="width:auto">${T.map(t => `<option value="${t}">${Conj.TENSES[t]}</option>`).join('')}</select></div><div id="ctab"></div></div>`;
      $('#vpool').onchange = e => { st.verbPool = +e.target.value; touch(); render(); };
      $('#vnew').onchange = e => { st.verbsNew = +e.target.value; touch(); };
      view.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { st.myTenses = PRESETS[b.dataset.pre].slice(); touch(); render(); });
      $('#gofreq').onclick = () => {
        if (!pool.length) { $('#ferr').textContent = 'Выберите объём: топ-100, 300 или 500'; return; }
        if (!(st.myTenses || []).length) { $('#ferr').textContent = 'Выберите хотя бы одно время'; return; }
        let src = pool.filter(x => card('vb:' + x.v)); if (src.length < 10) src = pool.slice(0, Math.max(20, src.length));
        const seen = new Set(), items = [];
        for (const x of drillItems({ id: 'f', drills: [{ tenses: st.myTenses, verbs: src.map(y => y.v) }] }, 80)) { const id = x.verb + x.tense + x.person; if (seen.has(id)) continue; seen.add(id); items.push(Object.assign(x, { cid: 'fp:' + id, noGrade: 1 })); if (items.length >= 20) break; }
        runQueue(items, { practice: 1 });
      };
      $('#vlist').onclick = () => {
        const tb = $('#vtable'); if (tb.innerHTML) { tb.innerHTML = ''; return; }
        const list = pool.length ? pool : VERBS;
        tb.innerHTML = `<div style="margin-top:10px">${list.map(x => { const c = card('vb:' + x.v); return `<div class="unit" data-cv="${esc(x.v)}"><span class="small mute" style="width:34px">${x.r}</span><div class="t"><b>${esc(x.v)}</b><div class="small mute">${esc(x.ru)}</div></div>${c ? `<span class="pill ${c.reps >= 3 ? 'ok' : 'grey'}">${c.reps >= 3 ? 'знаю' : 'учу'}</span>` : ''}</div>`; }).join('')}</div>`;
        tb.querySelectorAll('[data-cv]').forEach(r => r.onclick = () => { $('#cv').value = r.dataset.cv; show(); $('#cv').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      };
      view.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { st.myVerbs.splice(+b.dataset.rm, 1); touch(); render(); });
      const add = () => {
        const raw = $('#addv').value.toLowerCase().split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
        if (!raw.length) { $('#verr').textContent = 'Введите глагол в инфинитиве'; return; }
        const badV = raw.filter(v => !VERB_RE.test(v));
        const good = raw.filter(v => VERB_RE.test(v) && !(st.myVerbs || []).includes(v));
        st.myVerbs = (st.myVerbs || []).concat(good);
        if (good.length) touch();
        render();
        if (badV.length) { $('#verr').textContent = 'Не похоже на инфинитив: ' + badV.join(', ') + ' (нужно -ar, -er, -ir)'; $('#addv').value = badV.join(' '); }
        else if (good.length) toast('Добавлено: ' + good.join(', '));
      };
      $('#addbtn').onclick = add;
      $('#addv').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      $('#addv').addEventListener('input', () => $('#verr').textContent = '');
      $('#addset').onclick = () => { const set = sets[$('#vs').value] || []; const add2 = set.filter(v => !(st.myVerbs || []).includes(v)); st.myVerbs = (st.myVerbs || []).concat(add2); touch(); render(); toast(add2.length ? 'Добавлено глаголов: ' + add2.length : 'Все уже в списке'); };
      const cl = $('#clr'); if (cl) cl.onclick = () => { if (confirm('Очистить список глаголов?')) { st.myVerbs = []; touch(); render(); } };
      view.querySelectorAll('#tt input').forEach(i => i.onchange = () => { st.myTenses = [...view.querySelectorAll('#tt input:checked')].map(x => x.value); touch(); $('#err').textContent = ''; });
      $('#daily').onchange = e => { st.verbsDaily = e.target.checked; touch(); };
      $('#vpd').onchange = e => { st.verbsPerDay = +e.target.value; touch(); };
      $('#go').onclick = () => {
        if (!(st.myVerbs || []).length) { $('#err').textContent = 'Добавьте хотя бы один глагол'; return; }
        if (!(st.myTenses || []).length) { $('#err').textContent = 'Выберите хотя бы одно время'; return; }
        runQueue(myVerbItems(20), { practice: 1 });
      };
      function show() { const v = $('#cv').value.trim().toLowerCase(); if (!VERB_RE.test(v)) { $('#ctab').innerHTML = v ? '<div class="small mute">Введите инфинитив (-ar, -er, -ir)</div>' : ''; return; } const t = $('#ct').value; $('#ctab').innerHTML = `<div class="theory">${conjTable([v], t)}</div><div class="small mute">Генератор знает основные неправильные глаголы; редкие могут спрягаться неточно.</div>${(st.myVerbs || []).includes(v) ? '' : `<button id="addone" style="margin-top:8px">+ В мои глаголы</button>`}`; const a1 = $('#addone'); if (a1) a1.onclick = () => { st.myVerbs = (st.myVerbs || []).concat(v); touch(); render(); $('#cv').value = v; }; }
      $('#cv').oninput = show; $('#ct').onchange = show;
    };
    render();
  };

  screens.stats = async () => {
    const cards = Object.values(S.cards);
    const words = cards.filter(c => c.id.startsWith('w:'));
    const known = words.filter(c => c.reps >= 3).length;
    const gDone = COURSE.units.filter(u => u.kind === 'grammar' && lessonState(u.id).done).length;
    const gAll = COURSE.units.filter(u => u.kind === 'grammar').length;
    const vDone = COURSE.units.filter(u => u.kind === 'vocab' && lessonState(u.id).done).length;
    const vAll = COURSE.units.filter(u => u.kind === 'vocab').length;
    let n7 = 0, ok7 = 0, sec7 = 0; const d = new Date();
    for (let i = 0; i < 7; i++) { const s = dayStat(today(d)); if (s) { n7 += s.n || 0; ok7 += s.ok || 0; sec7 += s.sec || 0; } d.setDate(d.getDate() - 1); }
    const heat = []; const h = new Date(); h.setDate(h.getDate() - 83);
    for (let i = 0; i < 84; i++) { const s = dayStat(today(h)); const m = s ? s.sec / 60 : 0; const a = m === 0 ? 0 : m < 5 ? 0.3 : m < 15 ? 0.6 : 1; heat.push(`<i title="${today(h)}: ${Math.round(m)} мин" style="${a ? `background:var(--acc);opacity:${a}` : ''}"></i>`); h.setDate(h.getDate() + 1); }
    const hard = cards.filter(c => c.lapses >= 2).sort((a, b) => b.lapses - a.lapses).slice(0, 12);
    const hardRows = [];
    for (const c of hard) { const its = await itemsForCard(c.id); if (its[0]) hardRows.push(`<div class="small" style="padding:4px 0;border-bottom:1px solid var(--line)">${describe(its[0])} <span class="mute">· ошибок ${c.lapses}</span></div>`); }
    view.innerHTML = `<div class="stat"><div>Слов выучено<b>${known}</b><span class="small mute">в работе ${words.length}</span></div><div>Грамматика<b>${gDone} / ${gAll}</b></div><div>Темы слов<b>${vDone} / ${vAll}</b></div><div>Глаголы<b>${cards.filter(c => c.id.startsWith('vb:') && c.reps >= 3).length}</b><span class="small mute">в работе ${cards.filter(c => c.id.startsWith('vb:')).length}</span></div><div>За 7 дней<b>${fmtMin(sec7)}</b><span class="small mute">точность ${n7 ? Math.round(100 * ok7 / n7) : 0}%</span></div></div>
      <div class="card"><div class="mute small" style="margin-bottom:6px">Последние 12 недель</div><div class="heat" style="max-width:${15 * 12 * 7 / 7 * 1.0}px">${heat.join('')}</div></div>
      <div class="card"><b>Трудные места</b>${hardRows.join('') || '<div class="small mute">Пока нет</div>'}</div>`;
  };

  screens.settings = async () => {
    const st = S.settings;
    view.innerHTML = `<div class="card"><h2 style="margin-top:0">Занятия</h2>
      <label>Минут в день <select id="min">${[10, 15, 20, 25, 30, 45].map(m => `<option ${m === st.minutes ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label>Новых слов за занятие <select id="nw">${[5, 8, 10, 12, 15, 20].map(m => `<option ${m === st.newWords ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label>Новых упражнений по грамматике <select id="ni">${[4, 6, 8, 10, 12].map(m => `<option ${m === st.newItems ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label>Контрольная каждые <select id="cpn">${[[0, 'выключены'], [4, '4 раздела'], [6, '6 разделов'], [8, '8 разделов'], [10, '10 разделов'], [12, '12 разделов']].map(([v, l]) => `<option value="${v}" ${v === cpN() ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="small mute">Раздел — урок грамматики или тема лексики. Контрольная собирает задания по всем разделам блока; засчитывается от 80%.</div>
      <label>Начать с уровня <select id="lv">${LEVELS.map(l => `<option ${l === st.startLevel ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="card"><h2 style="margin-top:0">Вид</h2>
      <label>Размер шрифта <select id="fs">${[[85, 'мелкий'], [100, 'обычный'], [115, 'крупный'], [130, 'очень крупный'], [150, 'максимальный']].map(([v, l]) => `<option value="${v}" ${v === (st.font || 100) ? 'selected' : ''}>${l} (${v}%)</option>`).join('')}</select></label>
      <div class="small mute">Меняет размер текста заданий, уроков и списков.</div></div>
      <div class="card"><h2 style="margin-top:0">Озвучка</h2>
      <label>Голос <select id="vo"><option value="">по умолчанию (es-ES)</option>${voices.map(v => `<option ${v.name === st.voice ? 'selected' : ''} value="${esc(v.name)}">${esc(v.name)} (${v.lang})</option>`).join('')}</select></label>
      <label>Скорость <select id="rt">${[0.7, 0.8, 0.9, 0.95, 1, 1.1].map(r => `<option ${r === st.rate ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label class="row" style="margin-top:8px;gap:8px"><input type="checkbox" id="as" ${st.sound ? 'checked' : ''} style="width:auto"> Озвучка включена</label><div class="small mute">Если выключить, слова и фразы не произносятся сами и нет упражнений «на слух». Кнопка 🔊 у слова работает по нажатию. Переключать можно и в занятии — значок 🔊/🔇 вверху.</div>
      <div class="row" style="margin-top:8px"><button data-say="Hola, ¿qué tal? Vamos a aprender español.">Проверить голос</button></div>
      ${voices.length ? '' : '<div class="small mute">Испанский голос в браузере не найден. На Android: Настройки → Синтез речи → установить испанский; на iOS/macOS: Универсальный доступ → Устный контент → Голоса.</div>'}
      </div>
      <div class="card"><h2 style="margin-top:0">Объяснения от нейросети</h2>
      <label>Куда отправлять вопрос «Спросить…» <select id="ai">${Object.entries(AI).map(([k, a]) => `<option value="${k}" ${k === (st.ai || 'claude') ? 'selected' : ''}>${a.name}${a.prefill ? '' : ' (через буфер обмена)'}</option>`).join('')}</select></label>
      <div class="small mute">После ответа в задании появляется кнопка «🤖 Спросить…»: откроется выбранный чат с готовым вопросом (задание, ваш ответ, правильный ответ). Claude и ChatGPT подставляют вопрос сами; для Qwen и DeepSeek вопрос копируется — вставьте его в поле чата. Нужна учётная запись на сайте нейросети.</div></div>
      <div class="card"><h2 style="margin-top:0">Google-таблица</h2>
      <div id="gs"></div></div>
      <div class="card"><h2 style="margin-top:0">Данные</h2>
      <div class="row"><button id="exp">Экспорт JSON</button><label class="chip" style="border:1px solid var(--line);padding:10px 16px;border-radius:10px;margin:0;cursor:pointer">Импорт JSON<input type="file" id="imp" accept=".json" hidden></label><button id="rst" class="ghost" style="color:var(--bad)">Сбросить прогресс</button></div>
      <div class="small mute" style="margin-top:8px">Устройство: ${S.device}</div></div>`;
    const set = (k, v) => { st[k] = v; save(); };
    $('#min').onchange = e => set('minutes', +e.target.value);
    $('#nw').onchange = e => set('newWords', +e.target.value);
    $('#ni').onchange = e => set('newItems', +e.target.value);
    $('#cpn').onchange = e => set('cpEvery', +e.target.value);
    $('#lv').onchange = e => { set('startLevel', e.target.value); S.pointer = { grammar: '', vocab: '' }; save(); };
    $('#vo').onchange = e => set('voice', e.target.value);
    $('#rt').onchange = e => set('rate', +e.target.value);
    $('#ai').onchange = e => set('ai', e.target.value);
    $('#fs').onchange = e => { set('font', +e.target.value); applyFont(); };
    $('#as').onchange = e => { set('sound', e.target.checked); if (!e.target.checked) try { speechSynthesis.cancel(); } catch (x) { } };
    $('#exp').onclick = () => { const b = new Blob([JSON.stringify(S)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'espanol-progress-' + today() + '.json'; a.click(); };
    $('#imp').onchange = async e => { try { const d = JSON.parse(await e.target.files[0].text()); if (!d.cards) throw 0; mergeIn({ cards: d.cards, lessons: d.lessons, sessions: d.sessions || {} }); toast('Импортировано'); } catch (x) { toast('Не тот файл'); } };
    $('#rst').onclick = () => { if (confirm('Удалить весь прогресс на этом устройстве? Данные в Google-таблице останутся.')) { const dev = S.device, sid = S.sheetId; S = defState(); S.device = dev; S.sheetId = sid; save(); go('home'); } };
    renderGS();
    for (const h of HOOKS.settings) await h(view);
  };

  // ---------- Google Sheets sync ----------
  let token = null, tokenExp = 0, tokenClient = null, gisLoaded = null;
  const G = { on: () => !!CFG.GOOGLE_CLIENT_ID };
  function setSync(t) { const s = $('#sync'); if (s) s.textContent = t; }
  function loadGIS() {
    if (gisLoaded) return gisLoaded;
    gisLoaded = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    return gisLoaded;
  }
  async function getToken(interactive) {
    if (token && Date.now() < tokenExp - 60e3) return token;
    await loadGIS();
    return new Promise((res, rej) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CFG.GOOGLE_CLIENT_ID, scope: 'https://www.googleapis.com/auth/drive.file',
        callback: r => { if (r.error) return rej(new Error(r.error)); token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000; localStorage.setItem('espB1.gauth', '1'); res(token); },
        error_callback: e => rej(new Error(e.type || 'auth'))
      });
      tokenClient.requestAccessToken({ prompt: interactive ? 'consent' : '' });
    });
  }
  async function gapi(url, opt = {}) {
    const t = await getToken(false);
    const r = await fetch(url, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, opt.headers || {}) }));
    if (r.status === 401) { token = null; throw new Error('auth'); }
    if (!r.ok) throw new Error('Google API ' + r.status + ': ' + (await r.text()).slice(0, 200));
    return r.status === 204 ? null : r.json();
  }
  const SH = 'https://sheets.googleapis.com/v4/spreadsheets/', DR = 'https://www.googleapis.com/drive/v3/files';
  const HEAD = { Cards: ['id', 'due', 'interval_days', 'ease', 'reps', 'lapses', 'updated'], Lessons: ['unit', 'title', 'theory', 'test_best', 'done', 'updated'], Sessions: ['date', 'device', 'seconds', 'answers', 'correct', 'updated'], Log: ['time', 'card', 'kind', 'correct', 'ms', 'device'], MyWords: ['es', 'ru', 'example', 'updated', 'definition_rae'], Settings: ['key', 'value', 'updated'] };
  let sheetsChecked = false;
  async function ensureTabs(id) {
    if (sheetsChecked) return; const m = await gapi(`${SH}${id}?fields=sheets.properties.title`);
    const have = (m.sheets || []).map(x => x.properties.title); const miss = Object.keys(HEAD).filter(t => !have.includes(t));
    if (miss.length) { await gapi(`${SH}${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: miss.map(t => ({ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } })) }) }); await gapi(`${SH}${id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: miss.map(t => ({ range: t + '!A1', values: [HEAD[t]] })) }) }); }
    sheetsChecked = true;
  }
  async function ensureSheet() {
    if (S.sheetId) return S.sheetId;
    const q = encodeURIComponent(`appProperties has { key='app' and value='${CFG.APP_TAG}' } and trashed=false`);
    const f = await gapi(`${DR}?q=${q}&fields=files(id,name)&spaces=drive`);
    if (f.files && f.files.length) { S.sheetId = f.files[0].id; save(); return S.sheetId; }
    const sh = await gapi(SH.slice(0, -1), { method: 'POST', body: JSON.stringify({ properties: { title: CFG.SHEET_TITLE }, sheets: Object.keys(HEAD).map(t => ({ properties: { title: t, gridProperties: { frozenRowCount: 1 } } })) }) });
    S.sheetId = sh.spreadsheetId; save();
    await gapi(`${DR}/${S.sheetId}`, { method: 'PATCH', body: JSON.stringify({ appProperties: { app: CFG.APP_TAG } }) });
    await gapi(`${SH}${S.sheetId}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: Object.keys(HEAD).map(t => ({ range: t + '!A1', values: [HEAD[t]] })) }) });
    return S.sheetId;
  }
  const iso = ms => ms ? new Date(ms).toISOString() : '';
  const fromIso = s => s ? Date.parse(s) || +s || 0 : 0;
  function mergeIn(rem) {
    for (const id in rem.cards || {}) { const a = S.cards[id], b = rem.cards[id]; if (!a || b.upd > a.upd) S.cards[id] = b; }
    for (const id in rem.lessons || {}) { const a = S.lessons[id], b = rem.lessons[id]; if (!a || b.upd > a.upd) S.lessons[id] = Object.assign({}, a || {}, b); }
    S.remoteSessions = rem.sessionsByDev || S.remoteSessions || {};
    save();
  }
  let syncing = false, syncT = null;
  function syncSoon() { if (!G.on() || !localStorage.getItem('espB1.gauth')) return; clearTimeout(syncT); syncT = setTimeout(() => sync(false).catch(() => { }), 1500); }
  async function sync(interactive) {
    if (!G.on() || syncing) return; syncing = true; setSync('синхронизация…');
    try {
      if (interactive) await getToken(true);
      const id = await ensureSheet(); await ensureTabs(id);
      const g = await gapi(`${SH}${id}/values:batchGet?ranges=Cards!A2:G&ranges=Lessons!A2:F&ranges=Sessions!A2:F&ranges=MyWords!A2:E&ranges=Settings!A2:C`);
      const [cR, lR, sR, mR, stR] = g.valueRanges.map(v => v.values || []);
      const remSet = {}; stR.forEach(r => { if (r[0]) remSet[r[0]] = r; });
      if (remSet.myVerbs && fromIso(remSet.myVerbs[2]) > (S.settings.verbsUpd || 0)) { try { const v = JSON.parse(remSet.myVerbs[1]); S.settings.myVerbs = v.myVerbs || []; S.settings.myTenses = v.myTenses || ['pres']; S.settings.verbsDaily = !!v.verbsDaily; S.settings.verbsPerDay = v.verbsPerDay ?? 5; if (v.verbPool != null) S.settings.verbPool = v.verbPool; if (v.verbsNew) S.settings.verbsNew = v.verbsNew; S.settings.verbsUpd = fromIso(remSet.myVerbs[2]); } catch (e) { } }
      if (remSet.hardWords) { try { const R = JSON.parse(remSet.hardWords[1]); const H = S.hard = S.hard || {}; for (const k in R) if (!H[k] || (R[k].upd || 0) > (H[k].upd || 0)) H[k] = R[k]; } catch (e) { } }
      const del = new Set(S.myWordsDeleted || []);
      mR.forEach(r => { if (!r[0] || del.has(r[0])) return; const ex = (S.myWords = S.myWords || []).find(w => w.es === r[0]); const upd = fromIso(r[3]); if (!ex) S.myWords.push({ es: r[0], ru: r[1] || '', ex: r[2] || '', def: r[4] || '', upd }); else if (upd > (ex.upd || 0)) Object.assign(ex, { ru: r[1] || '', ex: r[2] || '', def: r[4] || '', upd }); });
      const rem = { cards: {}, lessons: {}, sessionsByDev: {} };
      cR.forEach(r => { if (r[0]) rem.cards[r[0]] = { id: r[0], due: fromIso(r[1]), iv: +r[2] || 0, ef: +r[3] || 2.5, reps: +r[4] || 0, lapses: +r[5] || 0, upd: fromIso(r[6]) }; });
      lR.forEach(r => { if (r[0]) rem.lessons[r[0]] = { theory: +r[2] || 0, test: +r[3] || 0, done: +r[4] || 0, upd: fromIso(r[5]) }; });
      sR.forEach(r => { if (r[0] && r[1] !== S.device) (rem.sessionsByDev[r[0]] = rem.sessionsByDev[r[0]] || []).push({ dev: r[1], sec: +r[2] || 0, n: +r[3] || 0, ok: +r[4] || 0 }); });
      mergeIn(rem);
      // sessions: mine + other devices rows
      const myRows = Object.entries(S.sessions).map(([d, s]) => [d, S.device, s.sec || 0, s.n || 0, s.ok || 0, iso(s.upd)]);
      const others = sR.filter(r => r[0] && r[1] !== S.device);
      const cards = Object.values(S.cards).map(c => [c.id, iso(c.due), c.iv, Math.round(c.ef * 100) / 100, c.reps, c.lapses, iso(c.upd)]);
      const lessons = Object.entries(S.lessons).filter(([k, v]) => v.upd).map(([k, v]) => [k, UNITS[k] ? UNITS[k].title : k.startsWith('cp:') ? 'Контрольная' : '', v.theory ? 1 : 0, v.test || 0, v.done ? 1 : 0, iso(v.upd)]);
      const myRowsW = (S.myWords || []).map(w => [w.es, w.ru || '', w.ex || '', iso(w.upd), w.def || '']);
      await gapi(`${SH}${id}/values:batchClear`, { method: 'POST', body: JSON.stringify({ ranges: ['Cards!A2:G', 'Lessons!A2:F', 'Sessions!A2:F', 'MyWords!A2:E', 'Settings!A2:C'] }) });
      await gapi(`${SH}${id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: [{ range: 'Cards!A2', values: cards.length ? cards : [['']] }, { range: 'Lessons!A2', values: lessons.length ? lessons : [['']] }, { range: 'Sessions!A2', values: others.concat(myRows).length ? others.concat(myRows) : [['']] }, { range: 'MyWords!A1', values: [HEAD.MyWords] }, { range: 'MyWords!A2', values: myRowsW.length ? myRowsW : [['']] }, { range: 'Settings!A2', values: [['myVerbs', JSON.stringify({ myVerbs: S.settings.myVerbs || [], myTenses: S.settings.myTenses || [], verbsDaily: !!S.settings.verbsDaily, verbsPerDay: S.settings.verbsPerDay ?? 5, verbPool: S.settings.verbPool ?? 100, verbsNew: S.settings.verbsNew || 5 }), iso(S.settings.verbsUpd || Date.now())], ['hardWords', JSON.stringify(pruneHard()), iso(Date.now())]] }] }) });
      S.myWordsDeleted = [];
      const newLog = S.log.slice(S.logSynced);
      if (newLog.length) { await gapi(`${SH}${id}/values/Log!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: newLog }) }); S.logSynced = S.log.length; }
      S.lastSync = Date.now(); save();
      setSync('✓ ' + new Date().toLocaleTimeString().slice(0, 5));
    } catch (e) {
      console.warn(e); setSync(e.message === 'auth' || /popup|auth|access_denied/.test(e.message) ? 'нужен вход' : 'нет синхронизации');
      if (interactive) toast('Синхронизация: ' + e.message, 4000);
    } finally { syncing = false; }
  }
  function renderGS() {
    const b = $('#gs'); if (!b) return;
    if (!G.on()) { b.innerHTML = `<div class="small mute">Не настроено: впишите OAuth Client ID в <code>js/config.js</code> (см. README). Пока прогресс хранится только в этом браузере.</div>`; return; }
    const linked = localStorage.getItem('espB1.gauth');
    b.innerHTML = `<div class="small mute">${linked ? 'Подключено. ' + (S.sheetId ? `<a href="https://docs.google.com/spreadsheets/d/${S.sheetId}" target="_blank" rel="noopener">Открыть таблицу</a>` : '') + (S.lastSync ? ' · последняя синхронизация ' + new Date(S.lastSync).toLocaleString() : '') : 'Таблица создаётся на вашем Google Диске; приложение видит только её.'}</div>
      <div class="row" style="margin-top:10px"><button class="pri" id="gsync">${linked ? 'Синхронизировать' : 'Войти через Google'}</button>${linked ? '<button id="gout" class="ghost">Отключить</button>' : ''}</div>`;
    $('#gsync').onclick = () => sync(!linked || !token).then(renderGS);
    const o = $('#gout'); if (o) o.onclick = () => { localStorage.removeItem('espB1.gauth'); token = null; try { google.accounts.oauth2.revoke && token && google.accounts.oauth2.revoke(token); } catch (e) { } setSync(''); renderGS(); };
  }

  // ---------- my words ----------
  const HOOKS = { settings: [], drill: [] };
  function addMyWord(w) {
    S.myWords = S.myWords || [];
    const k = wordKey(w).toLowerCase();
    const i = S.myWords.findIndex(x => wordKey(x).toLowerCase() === k);
    const rec = { es: w.es.trim(), ru: (w.ru || '').trim(), ex: (w.ex || '').trim(), def: (w.def || '').trim(), upd: Date.now() };
    if (i >= 0) S.myWords[i] = rec; else S.myWords.push(rec);
    save(); syncSoon();
  }
  async function myScreen() {
    const my = S.myWords || [];
    view.innerHTML = `<div class="card"><span class="lvl">Личный словарь</span><h2 style="margin:4px 0 0">Мои слова</h2><div class="mute small">Слова, добавленные из словаря. Они идут в занятия первыми и повторяются как остальные. Нажмите на слово, чтобы увидеть перевод и толкование.</div>
      <div class="row" style="margin-top:12px">${my.length ? '<button id="mypr">Упражнения</button>' : ''}${my.length >= 4 ? '<button data-test="my">Проверочная</button>' : ''}</div></div>
      <div class="card">${my.length ? my.map((w, i) => { const c = card('w:my:' + wordKey(w)); return `<div class="unit" style="cursor:default"><div class="t"><b class="myw" data-i="${i}" style="cursor:pointer">${esc(w.es)}</b> ${spk(w.es)}<div class="mydet" id="myd${i}" style="display:none">${w.ru ? `<div class="small">${esc(w.ru)}</div>` : ''}${w.def ? `<div class="small mute" style="margin-top:2px">📖 ${esc(w.def)}</div>` : ''}${w.ex ? `<div class="small mute"><i>${esc(w.ex)}</i></div>` : ''}<button class="chip small" data-rae="${i}" style="margin-top:4px">Полная статья RAE</button></div></div>${c ? `<span class="pill ${c.reps >= 3 ? 'ok' : 'grey'}">${c.reps >= 3 ? 'знаю' : 'учу'}</span>` : ''}<button class="ghost small" data-del="${i}" aria-label="Удалить">✕</button></div>`; }).join('') : '<div class="small mute">Пока пусто.</div>'}</div>`;
    view.querySelectorAll('.myw').forEach(b => b.onclick = () => { const d = $('#myd' + b.dataset.i); d.style.display = d.style.display === 'none' ? '' : 'none'; });
    view.querySelectorAll('[data-rae]').forEach(b => b.onclick = () => { const w = my[+b.dataset.rae]; if (window.Dict) Dict.openSheet(wordKey(w).replace(/,.*$/, '').split(/\s*\/\s*/)[0]); });
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const w = my[+b.dataset.del]; if (!confirm('Удалить «' + w.es + '»?')) return; delete S.cards['w:my:' + wordKey(w)]; my.splice(+b.dataset.del, 1); S.myWordsDeleted = (S.myWordsDeleted || []).concat(w.es); save(); syncSoon(); myScreen(); });
    const pr = $('#mypr'); if (pr) pr.onclick = async () => { const D = await unitData('my'); runQueue(shuffle(D.words).slice(0, 12).map(w => wordItems(D, w, D.words.length >= 4 ? 'test' : undefined)).map(it => D.words.length < 4 && ['wchoice', 'wrev', 'waudio'].includes(it.t) ? Object.assign(it, { t: 'wtype' }) : it), { practice: 1 }); };
  }

  // ---------- boot ----------
  (async function boot() {
    try { await loadCourse(); }
    catch (e) { view.innerHTML = `<div class="fb bad">Не удалось загрузить курс (data/course.json). Откройте приложение через веб-сервер или GitHub Pages, а не как файл.</div>`; return; }
    go('home');
    if (G.on() && localStorage.getItem('espB1.gauth')) setTimeout(() => sync(false).catch(() => { }), 800);
    setInterval(() => { if (!RUN) syncSoon(); }, 5 * 60e3);
    document.addEventListener('visibilitychange', () => { if (document.hidden) syncSoon(); });
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  })();
  window.__app = { S: () => S, conj: Conj, buildSession, unitData, check, esc, md, el, toast, speak, spk, go, save, course: () => COURSE, hooks: HOOKS, addMyWord, verbs: () => VERBS, google: { on: () => G.on(), linked: () => !!localStorage.getItem('espB1.gauth'), getToken, gapi }, cfg: CFG };
})();
