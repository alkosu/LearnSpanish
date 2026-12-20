// Spanish conjugator: regular rules + irregular tables for common verbs.
// Persons: 0 yo, 1 tú, 2 él/ella/usted, 3 nosotros, 4 vosotros, 5 ellos/ustedes
(function (global) {
  const PERS = ['yo', 'tú', 'él / ella / usted', 'nosotros', 'vosotros', 'ellos / ustedes'];
  const TENSES = {
    pres: 'Presente', indef: 'Pretérito indefinido', imperf: 'Pretérito imperfecto',
    perf: 'Pretérito perfecto', plus: 'Pluscuamperfecto', fut: 'Futuro simple',
    cond: 'Condicional simple', subj: 'Presente de subjuntivo', imp: 'Imperativo afirmativo',
    impneg: 'Imperativo negativo', ger: 'Gerundio', part: 'Participio',
    subjimp: 'Imperfecto de subjuntivo', subjperf: 'Perfecto de subjuntivo', subjplus: 'Pluscuamperfecto de subjuntivo',
    futperf: 'Futuro compuesto', condperf: 'Condicional compuesto'
  };
  const END = {
    pres: { ar: ['o', 'as', 'a', 'amos', 'áis', 'an'], er: ['o', 'es', 'e', 'emos', 'éis', 'en'], ir: ['o', 'es', 'e', 'imos', 'ís', 'en'] },
    indef: { ar: ['é', 'aste', 'ó', 'amos', 'asteis', 'aron'], er: ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'], ir: ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'] },
    imperf: { ar: ['aba', 'abas', 'aba', 'ábamos', 'abais', 'aban'], er: ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'], ir: ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'] },
    subj: { ar: ['e', 'es', 'e', 'emos', 'éis', 'en'], er: ['a', 'as', 'a', 'amos', 'áis', 'an'], ir: ['a', 'as', 'a', 'amos', 'áis', 'an'] }
  };
  const FUT = ['é', 'ás', 'á', 'emos', 'éis', 'án'];
  const COND = ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'];
  const STRONG = ['e', 'iste', 'o', 'imos', 'isteis', 'ieron'];
  const HABER_PRES = ['he', 'has', 'ha', 'hemos', 'habéis', 'han'];
  const HABER_IMPF = ['había', 'habías', 'había', 'habíamos', 'habíais', 'habían'];

  // stem changes: which persons of present (0,1,2,5) change
  const STEM = {
    ie: 'cerrar comenzar empezar pensar despertar entender perder querer preferir sentir mentir divertir encender fregar nevar recomendar sentar merendar calentar atravesar defender convertir sugerir herir hervir referir negar arrepentir invertir advertir regar sembrar confesar apretar temblar atender acertar manifestar gobernar extender tender ascender descender consentir requerir digerir pervertir divertir',
    ue: 'contar costar encontrar mostrar probar recordar soñar volar acostar almorzar aprobar colgar sonar poder volver mover llover doler devolver resolver morder oler dormir morir soler demostrar acordar soltar comprobar renovar esforzar rogar absolver envolver promover conmover forzar torcer cocer recostar descolgar',
    i: 'pedir servir repetir vestir seguir conseguir elegir corregir medir reír sonreír freír despedir impedir competir',
    jugar: 'jugar'
  };
  const stemType = {};
  for (const k in STEM) STEM[k].split(' ').forEach(v => stemType[v] = k);

  const YO = { // irregular 1st person present (and therefore subjunctive stem)
    tener: 'tengo', venir: 'vengo', poner: 'pongo', hacer: 'hago', salir: 'salgo', decir: 'digo', traer: 'traigo',
    oír: 'oigo', caer: 'caigo', valer: 'valgo', ver: 'veo', saber: 'sé', caber: 'quepo', dar: 'doy', estar: 'estoy',
    conocer: 'conozco', conducir: 'conduzco', traducir: 'traduzco', producir: 'produzco', parecer: 'parezco',
    ofrecer: 'ofrezco', nacer: 'nazco', crecer: 'crezco', agradecer: 'agradezco', obedecer: 'obedezco', merecer: 'merezco',
    establecer: 'establezco', desaparecer: 'desaparezco', aparecer: 'aparezco', pertenecer: 'pertenezco',
    coger: 'cojo', escoger: 'escojo', recoger: 'recojo', proteger: 'protejo', elegir: 'elijo', corregir: 'corrijo', dirigir: 'dirijo', exigir: 'exijo',
    seguir: 'sigo', conseguir: 'consigo', distinguir: 'distingo', construir: 'construyo', destruir: 'destruyo', huir: 'huyo', incluir: 'incluyo', concluir: 'concluyo', contribuir: 'contribuyo', sustituir: 'sustituyo', distribuir: 'distribuyo'
  };
  const FULL = {
    ser: { pres: ['soy', 'eres', 'es', 'somos', 'sois', 'son'], indef: ['fui', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron'], imperf: ['era', 'eras', 'era', 'éramos', 'erais', 'eran'], subj: ['sea', 'seas', 'sea', 'seamos', 'seáis', 'sean'], imp: [null, 'sé', 'sea', 'seamos', 'sed', 'sean'] },
    ir: { pres: ['voy', 'vas', 'va', 'vamos', 'vais', 'van'], indef: ['fui', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron'], imperf: ['iba', 'ibas', 'iba', 'íbamos', 'ibais', 'iban'], subj: ['vaya', 'vayas', 'vaya', 'vayamos', 'vayáis', 'vayan'], imp: [null, 've', 'vaya', 'vamos', 'id', 'vayan'] },
    estar: { pres: ['estoy', 'estás', 'está', 'estamos', 'estáis', 'están'], subj: ['esté', 'estés', 'esté', 'estemos', 'estéis', 'estén'] },
    dar: { pres: ['doy', 'das', 'da', 'damos', 'dais', 'dan'], indef: ['di', 'diste', 'dio', 'dimos', 'disteis', 'dieron'], subj: ['dé', 'des', 'dé', 'demos', 'deis', 'den'] },
    haber: { pres: ['he', 'has', 'ha', 'hemos', 'habéis', 'han'], subj: ['haya', 'hayas', 'haya', 'hayamos', 'hayáis', 'hayan'] },
    saber: { subj: ['sepa', 'sepas', 'sepa', 'sepamos', 'sepáis', 'sepan'] },
    ver: { pres: ['veo', 'ves', 've', 'vemos', 'veis', 'ven'], imperf: ['veía', 'veías', 'veía', 'veíamos', 'veíais', 'veían'], indef: ['vi', 'viste', 'vio', 'vimos', 'visteis', 'vieron'] },
    oír: { pres: ['oigo', 'oyes', 'oye', 'oímos', 'oís', 'oyen'] },
    adquirir: { pres: ['adquiero', 'adquieres', 'adquiere', 'adquirimos', 'adquirís', 'adquieren'], subj: ['adquiera', 'adquieras', 'adquiera', 'adquiramos', 'adquiráis', 'adquieran'] },
    reír: { pres: ['río', 'ríes', 'ríe', 'reímos', 'reís', 'ríen'], indef: ['reí', 'reíste', 'rio', 'reímos', 'reísteis', 'rieron'], subj: ['ría', 'rías', 'ría', 'riamos', 'riais', 'rían'] },
    sonreír: { pres: ['sonrío', 'sonríes', 'sonríe', 'sonreímos', 'sonreís', 'sonríen'], indef: ['sonreí', 'sonreíste', 'sonrio', 'sonreímos', 'sonreísteis', 'sonrieron'], subj: ['sonría', 'sonrías', 'sonría', 'sonriamos', 'sonriais', 'sonrían'] },
    freír: { pres: ['frío', 'fríes', 'fríe', 'freímos', 'freís', 'fríen'], indef: ['freí', 'freíste', 'frio', 'freímos', 'freísteis', 'frieron'], subj: ['fría', 'frías', 'fría', 'friamos', 'friais', 'frían'] }
  };
  const STRONG_STEM = {
    tener: 'tuv', estar: 'estuv', andar: 'anduv', poder: 'pud', poner: 'pus', saber: 'sup', caber: 'cup', haber: 'hub',
    querer: 'quis', hacer: 'hic', venir: 'vin', decir: 'dij', traer: 'traj', conducir: 'conduj', traducir: 'traduj', producir: 'produj'
  };
  const FUT_STEM = {
    tener: 'tendr', poner: 'pondr', salir: 'saldr', venir: 'vendr', valer: 'valdr', poder: 'podr', saber: 'sabr',
    haber: 'habr', caber: 'cabr', querer: 'querr', hacer: 'har', decir: 'dir', mantener: 'mantendr', obtener: 'obtendr', contener: 'contendr', proponer: 'propondr', suponer: 'supondr', componer: 'compondr', deshacer: 'deshar', satisfacer: 'satisfar'
  };
  const PART = {
    abrir: 'abierto', cubrir: 'cubierto', descubrir: 'descubierto', decir: 'dicho', escribir: 'escrito', describir: 'descrito',
    hacer: 'hecho', deshacer: 'deshecho', morir: 'muerto', poner: 'puesto', proponer: 'propuesto', componer: 'compuesto', suponer: 'supuesto',
    romper: 'roto', ver: 'visto', prever: 'previsto', volver: 'vuelto', devolver: 'devuelto', resolver: 'resuelto', satisfacer: 'satisfecho',
    freír: 'frito', imprimir: 'impreso'
  };
  const IMP_TU = { decir: 'di', hacer: 'haz', ir: 've', poner: 'pon', salir: 'sal', ser: 'sé', tener: 'ten', venir: 'ven' };
  const GER = { ir: 'yendo', poder: 'pudiendo', decir: 'diciendo', venir: 'viniendo', oír: 'oyendo', leer: 'leyendo', creer: 'creyendo', caer: 'cayendo', traer: 'trayendo', construir: 'construyendo', huir: 'huyendo', incluir: 'incluyendo', destruir: 'destruyendo', reír: 'riendo', sonreír: 'sonriendo', freír: 'friendo', dormir: 'durmiendo', morir: 'muriendo' };
  // prefixed compounds inherit
  const PREFIX = ['man', 'ob', 'con', 'de', 'pro', 'su', 'com', 'des', 'pre', 'dis', 're', 'sobre', 'ex', 'im', 'inter', 'contra'];

  function base(v) {
    if (FULL[v] || STRONG_STEM[v] || YO[v] || stemType[v]) return null;
    for (const b of ['tener', 'poner', 'venir', 'hacer', 'decir', 'traer', 'volver', 'seguir']) {
      if (v.endsWith(b) && v !== b) return { pre: v.slice(0, -b.length), b };
    }
    return null;
  }
  const cls = v => v.endsWith('ar') ? 'ar' : v.endsWith('er') ? 'er' : 'ir';
  const stemOf = v => v.slice(0, -2);
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  function stemChange(stem, type) {
    // change the last vowel e/o/u of the stem
    const map = { ie: ['e', 'ie'], ue: ['o', 'ue'], i: ['e', 'i'], jugar: ['u', 'ue'] }[type];
    const i = stem.lastIndexOf(map[0]);
    if (i < 0) return stem;
    let out = stem.slice(0, i) + map[1] + stem.slice(i + 1);
    if (type === 'ue' && out.startsWith('ue') && stem.startsWith('o')) out = 'h' + out; // oler -> huelo
    return out;
  }

  function present(v) {
    if (FULL[v] && FULL[v].pres) return FULL[v].pres.slice();
    const b = base(v); if (b) return present(b.b).map(f => b.pre + f.replace(/^/, '')).map((f, i) => i === 1 && b.b === 'venir' ? f : f).map(fixAccentPrefix(b));
    const c = cls(v), st = stemOf(v), e = END.pres[c];
    let forms = e.map(x => st + x);
    const t = stemType[v];
    if (t) [0, 1, 2, 5].forEach(i => forms[i] = stemChange(st, t) + e[i]);
    if (/uir$/.test(v) && v !== 'seguir' && !/guir$/.test(v)) [0, 1, 2, 5].forEach(i => forms[i] = st + 'y' + e[i]);
    if (YO[v]) forms[0] = YO[v];
    else if (/ger$|gir$/.test(v)) forms[0] = st.slice(0, -1) + 'jo';
    else if (/guir$/.test(v)) forms[0] = (t ? stemChange(st, t) : st).slice(0, -1) + 'o';
    else if (/[aeiou]cer$|[aeiou]cir$/.test(v) && !['hacer', 'decir', 'cocer', 'mecer'].includes(v)) forms[0] = st.slice(0, -1) + 'zco';
    else if (/[^aeiou]cer$|[^aeiou]cir$|^cocer$/.test(v)) forms[0] = (t ? stemChange(st, t) : st).slice(0, -1) + 'zo';
    if (['tener', 'venir', 'decir'].includes(v)) {
      const m = { tener: ['tienes', 'tiene', 'tienen'], venir: ['vienes', 'viene', 'vienen'], decir: ['dices', 'dice', 'dicen'] }[v];
      forms[1] = m[0]; forms[2] = m[1]; forms[5] = m[2];
    }
    if (ACC_I.includes(v)) [0, 1, 2, 5].forEach(i => forms[i] = accentStemVowel(st) + e[i]);
    return forms;
  }
  const ACC_I = ['enviar', 'confiar', 'esquiar', 'fotografiar', 'guiar', 'variar', 'continuar', 'actuar', 'graduar', 'evaluar', 'situar', 'reunir', 'prohibir', 'vaciar', 'enfriar', 'criar', 'desviar', 'ampliar', 'espiar', 'fiar', 'acentuar', 'efectuar', 'rehusar', 'aislar'];
  function accentStemVowel(st) { const i = Math.max(st.lastIndexOf('i'), st.lastIndexOf('u')); return st.slice(0, i) + (st[i] === 'i' ? 'í' : 'ú') + st.slice(i + 1); }
  function fixAccentPrefix(b) {
    return f => {
      // compounds of poner/tener/venir/hacer/decir drop written accent in tú imperative etc.; present is fine
      return f;
    };
  }

  function preterite(v) {
    if (FULL[v] && FULL[v].indef) return FULL[v].indef.slice();
    const b = base(v); if (b) return preterite(b.b).map(f => b.pre + f).map(f => b.b === 'ver' ? f : f);
    if (!STRONG_STEM[v] && /ducir$/.test(v)) STRONG_STEM[v] = v.slice(0, -4) + 'uj';
    if (STRONG_STEM[v]) {
      const s = STRONG_STEM[v];
      return STRONG.map((x, i) => {
        if (i === 2 && v === 'hacer') return 'hizo';
        if (i === 5 && s.endsWith('j')) return s + 'eron';
        return s + x;
      });
    }
    const c = cls(v), st = stemOf(v);
    let forms = END.indef[c].map(x => st + x);
    if (c === 'ar') {
      if (v.endsWith('car')) forms[0] = st.slice(0, -1) + 'qué';
      if (v.endsWith('gar')) forms[0] = st + 'ué';
      if (v.endsWith('zar')) forms[0] = st.slice(0, -1) + 'cé';
    } else {
      // -er/-ir with vowel before ending: leer, creer, caer, oír, construir...
      if (/[aeo]er$|[aeo]ír$|uir$/.test(v) && !/guir$/.test(v)) {
        const s2 = v.endsWith('ír') ? v.slice(0, -2) : st;
        forms = [s2 + 'í', s2 + 'íste', s2 + 'yó', s2 + 'ímos', s2 + 'ísteis', s2 + 'yeron'];
        if (/uir$/.test(v)) forms = [st + 'í', st + 'iste', st + 'yó', st + 'imos', st + 'isteis', st + 'yeron'];
      }
      if (c === 'ir') {
        const t = stemType[v];
        if (t === 'i' || t === 'ie') { const s3 = stemChange(st, 'i'); forms[2] = s3 + 'ió'; forms[5] = s3 + 'ieron'; }
        if (t === 'ue') { const i = st.lastIndexOf('o'); const s3 = st.slice(0, i) + 'u' + st.slice(i + 1); forms[2] = s3 + 'ió'; forms[5] = s3 + 'ieron'; }
      }
    }
    return forms;
  }

  function imperfect(v) {
    if (FULL[v] && FULL[v].imperf) return FULL[v].imperf.slice();
    const c = cls(v), st = v.endsWith('ír') ? v.slice(0, -2) : stemOf(v);
    return END.imperf[c].map(x => st + x);
  }

  function futStem(v) {
    if (FUT_STEM[v]) return FUT_STEM[v];
    const b = base(v); if (b && FUT_STEM[b.b]) return b.pre + FUT_STEM[b.b];
    return v.replace(/ír$/, 'ir');
  }
  const future = v => FUT.map(x => futStem(v) + x);
  const conditional = v => COND.map(x => futStem(v) + x);

  function participle(v) {
    if (PART[v]) return PART[v];
    for (const k in PART) if (v.endsWith(k) && v.length > k.length && ['volver', 'poner', 'hacer', 'decir', 'escribir', 'cubrir'].includes(k)) return v.slice(0, -k.length) + PART[k];
    const c = cls(v), st = v.endsWith('ír') ? v.slice(0, -2) : stemOf(v);
    if (c === 'ar') return st + 'ado';
    if (/[aeo]$/.test(st)) return st + 'ído';
    return st + 'ido';
  }
  function gerund(v) {
    if (GER[v]) return GER[v];
    const bb = base(v); if (bb && GER[bb.b]) return bb.pre + GER[bb.b];
    const c = cls(v), st = stemOf(v);
    if (c === 'ar') return st + 'ando';
    if (/[aeo]$/.test(st) || /uir$/.test(v) && !/guir$/.test(v)) return st + 'yendo';
    if (c === 'ir' && (stemType[v] === 'i' || stemType[v] === 'ie')) return stemChange(st, 'i') + 'iendo';
    if (c === 'ir' && stemType[v] === 'ue') { const i = st.lastIndexOf('o'); return st.slice(0, i) + 'u' + st.slice(i + 1) + 'iendo'; }
    return st + 'iendo';
  }

  function subjunctive(v) {
    if (FULL[v] && FULL[v].subj) return FULL[v].subj.slice();
    const b = base(v); if (b) return subjunctive(b.b).map(f => b.pre + f);
    const c = cls(v), e = END.subj[c];
    const yo = present(v)[0];
    let st = yo.replace(/o$/, '');
    if (yo === 'sé') st = 'sep';
    // orthographic -car -gar -zar -guar
    const fixOrth = s => c === 'ar' ? s.replace(/c$/, 'qu').replace(/g$/, 'gu').replace(/z$/, 'c') : s;
    let forms = e.map(x => fixOrth(st) + x);
    const t = stemType[v];
    const ns = fixOrth(stemOf(v));
    if (ACC_I.includes(v)) { forms[3] = ns + e[3]; forms[4] = ns + e[4]; }
    if (t) {
      // nosotros / vosotros: -ar/-er regular stem; -ir: e->i, o->u
      let nv = ns;
      if (c === 'ir') {
        if (t === 'ue') { const i = ns.lastIndexOf('o'); nv = ns.slice(0, i) + 'u' + ns.slice(i + 1); }
        else nv = stemChange(ns, 'i');
        if (/guir$/.test(v)) nv = nv.replace(/gu$/, 'g');
        if (/[gc]ir$/.test(v) && /[eo]?g$/.test(nv) && /gir$/.test(v)) nv = nv.replace(/g$/, 'j');
      }
      forms[3] = nv + e[3]; forms[4] = nv + e[4];
      if (c !== 'ir' && /guir$/.test(v)) { }
    } else if (YO[v] || /zco$/.test(yo) || /jo$/.test(yo) || /yo$/.test(yo) || /go$/.test(yo)) {
      // whole paradigm from yo stem (already)
    }
    return forms;
  }

  function imperative(v) {
    const pres = present(v), subj = subjunctive(v);
    const f = [null, pres[2], subj[2], subj[3], v.replace(/r$/, 'd').replace(/ír$/, 'íd'), subj[5]];
    if (FULL[v] && FULL[v].imp) return FULL[v].imp.slice();
    if (IMP_TU[v]) f[1] = IMP_TU[v];
    const b = base(v);
    if (b && IMP_TU[b.b]) f[1] = b.pre + addAccentLastSyl(IMP_TU[b.b], b);
    if (v === 'ir') f[4] = 'id';
    return f;
  }
  function addAccentLastSyl(s, b) { // obtener -> obtén, componer -> compón, prevenir -> prevén
    if (s === 'di' || s === 'haz') return s === 'haz' ? 'haz' : 'di';
    return s.replace(/e(n)$/, 'é$1').replace(/o(n)$/, 'ó$1');
  }
  function impNeg(v) { const s = subjunctive(v); return [null, 'no ' + s[1], 'no ' + s[2], 'no ' + s[3], 'no ' + s[4], 'no ' + s[5]]; }

  // ударение на последний гласный основы: tuvie → tuvié (tuviéramos), fue → fué
  function accLast(st) {
    const acc = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' };
    for (let k = st.length - 1; k >= 0; k--) if (acc[st[k]]) return st.slice(0, k) + acc[st[k]] + st.slice(k + 1);
    return st;
  }
  function conj(v, tense) {
    v = v.trim().toLowerCase();
    const refl = /(ar|er|ir|ír)se$/.test(v);
    if (v === 'irse' && tense === 'imp') return [null, 'vete', 'váyase', 'vámonos', 'idos', 'váyanse'];
    const inf = refl ? v.slice(0, -2) : v;
    let forms;
    switch (tense) {
      case 'pres': forms = present(inf); break;
      case 'indef': forms = preterite(inf); break;
      case 'imperf': forms = imperfect(inf); break;
      case 'fut': forms = future(inf); break;
      case 'cond': forms = conditional(inf); break;
      case 'subj': forms = subjunctive(inf); break;
      case 'perf': forms = HABER_PRES.map(h => h + ' ' + participle(inf)); break;
      case 'plus': forms = HABER_IMPF.map(h => h + ' ' + participle(inf)); break;
      case 'imp': forms = imperative(inf); break;
      case 'impneg': forms = impNeg(inf); break;
      case 'subjimp': { // от 3 л. мн. ч. индефинидо: tuvieron → tuviera
        const st = preterite(inf)[5].replace(/ron$/, '');
        forms = ['ra', 'ras', 'ra', 'ramos', 'rais', 'ran'].map((e, i) => i === 3 ? accLast(st) + e : st + e); break;
      }
      case 'subjperf': forms = ['haya', 'hayas', 'haya', 'hayamos', 'hayáis', 'hayan'].map(h => h + ' ' + participle(inf)); break;
      case 'subjplus': forms = ['hubiera', 'hubieras', 'hubiera', 'hubiéramos', 'hubierais', 'hubieran'].map(h => h + ' ' + participle(inf)); break;
      case 'futperf': forms = ['habré', 'habrás', 'habrá', 'habremos', 'habréis', 'habrán'].map(h => h + ' ' + participle(inf)); break;
      case 'condperf': forms = ['habría', 'habrías', 'habría', 'habríamos', 'habríais', 'habrían'].map(h => h + ' ' + participle(inf)); break;
      case 'ger': return [gerund(inf)];
      case 'part': return [participle(inf)];
      default: throw new Error('tense ' + tense);
    }
    if (refl) {
      const P = ['me', 'te', 'se', 'nos', 'os', 'se'];
      if (tense === 'imp') forms = forms.map((f, i) => f && encl(f, P[i], i));
      else if (tense === 'impneg') forms = forms.map((f, i) => f && f.replace(/^no /, 'no ' + P[i] + ' '));
      else forms = forms.map((f, i) => P[i] + ' ' + f);
    }
    return forms;
  }
  // affirmative imperative + enclitic, with accent: levántate, siéntese, levantaos, sentémonos
  function encl(f, p, i) {
    if (i === 3) f = f.replace(/s$/, '');
    if (i === 4) { f = f.replace(/d$/, ''); if (f === 'i') return 'idos'; return f.replace(/i$/, 'í') + 'os'; }
    return accentForEnclitic(f, p);
  }
  function accentForEnclitic(f, p) {
    // add written accent on the stressed syllable when word gets longer (2+ syllables -> esdrújula)
    const word = f + p;
    if (/[áéíóú]/.test(f)) return word.normalize('NFC');
    const syl = f.match(/[aeiou]+/g) || [];
    if (syl.length < 2 && p.length < 3) return word;
    // stress of f (llana): penultimate vowel group
    const vowels = [...f.matchAll(/[aeiouáéíóú]+/g)];
    const target = vowels.length >= 2 ? vowels[vowels.length - 2] : vowels[0];
    if (!target) return word;
    let g = target[0], idx = target.index;
    let pos = g.length > 1 ? (/[aeo]/.test(g) ? g.search(/[aeo]/) : g.length - 1) : 0;
    const acc = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' };
    const ng = g.slice(0, pos) + acc[g[pos]] + g.slice(pos + 1);
    return f.slice(0, idx) + ng + f.slice(idx + g.length) + p;
  }

  global.Conj = { conj, PERS, TENSES, strip, participle, gerund };
  if (typeof module !== 'undefined') module.exports = global.Conj;
})(typeof window !== 'undefined' ? window : globalThis);
