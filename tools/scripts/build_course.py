#!/usr/bin/env python3
"""Build vocab JSON from .voc sources and assemble data/course.json.
.voc format:
  @id v-b1-25 / @level B1 / @title ... / @ru ...
  es | ru | example (optional) | note (optional)
Adjectives can be written as 'nuevo, -a' ; alternatives 'aceituna / oliva'.
"""
import json, re, sys, pathlib

APP = pathlib.Path(sys.argv[1])
SRC = pathlib.Path(sys.argv[2])

TR_INLINE = {}
def parse_voc(text, src):
    units = []; cur = None
    for ln, raw in enumerate(text.split('\n'), 1):
        line = raw.strip()
        if not line or line.startswith('//'): continue
        if line.startswith('@id '):
            cur = {'id': line[4:].strip(), 'words': []}; units.append(cur); continue
        if line.startswith('@'):
            k, v = line[1:].split(' ', 1); cur['titleRu' if k == 'ru' else k] = v.strip(); continue
        parts = [p.strip() for p in re.split(r'\s*\|\s*', line.rstrip('| ').strip())]
        if len(parts) < 2 or not parts[0] or not parts[1]:
            raise ValueError(f'{src}:{ln}: bad word line: {line}')
        w = {'es': parts[0], 'ru': parts[1]}
        if len(parts) > 2 and parts[2]:
            ex = parts[2]
            if ' = ' in ex:  # пример с переводом прямо в строке: «Ejemplo. = Пример.»
                ex, exru = [x.strip() for x in ex.split(' = ', 1)]
                TR_INLINE[ex] = exru
            w['ex'] = ex
        if len(parts) > 3 and parts[3]: w['note'] = parts[3]
        alt = []
        if re.match(r'^(el|la|los|las) .+, (el|la|los|las) .+$', w['es']):  # el casero, la casera
            for part in w['es'].split(', '):
                alt += [part, re.sub(r'^(el|la|los|las)\s+', '', part)]
        base = re.sub(r'^(el|la|los|las)\s+', '', w['es'])
        m = None if alt else re.match(r'^(.+?),\s*-?([a-záéíóú]+)$', base)
        if m:  # nuevo, -a  /  trabajador, -a / actor, actriz
            masc = m.group(1); suf = m.group(2)
            fem = suf if len(suf) > 3 else (masc[:-1] + suf if masc.endswith('o') else masc + suf)
            alt += [masc, fem]
        if ' / ' in base:
            alt += [a.strip() for a in base.split(' / ')]
        if alt: w['alt'] = alt
        cur['words'].append(w)
    return units

EXTRA = {}
for f in sorted(SRC.glob('ex_*.txt')):
    for ln, raw in enumerate(f.read_text(encoding='utf-8').split('\n'), 1):
        raw = raw.strip()
        if not raw or raw.startswith('//'): continue
        parts = [x.strip() for x in raw.split(' || ')]
        if len(parts) < 2: raise ValueError(f'{f}:{ln}: bad example line: {raw}')
        EXTRA.setdefault(parts[0], []).extend([x for x in parts[1:] if x])
TR = {}
trf = SRC / 'tr_ex.txt'
if trf.exists():
    for raw in trf.read_text(encoding='utf-8').split('\n'):
        if not raw.strip() or raw.startswith('//'): continue
        es, ru = raw.split(' || ', 1); TR[es.strip()] = ru.strip()
no_tr = []
used_extra = set()
course_units = []
vocab_units = {}
for f in sorted(SRC.glob('*.voc')):
    for u in parse_voc(f.read_text(encoding='utf-8'), f):
        for w in u['words']:
            exs = ([w['ex']] if w.get('ex') else []) + EXTRA.get(w['es'], [])
            if w['es'] in EXTRA: used_extra.add(w['es'])
            seen = []
            for x in exs:
                if x not in seen: seen.append(x)
            if seen: w['ex'] = seen[0]; w['exs'] = seen
            if seen:
                w['exr'] = [TR.get(x) or TR_INLINE.get(x, '') for x in seen]
                no_tr += [x for x in seen if x not in TR and x not in TR_INLINE]
        ids = [w['es'] for w in u['words']]
        dup = {x for x in ids if ids.count(x) > 1}
        if dup: print('WARN duplicate words in', u['id'], dup)
        (APP / 'data/vocab' / (u['id'] + '.json')).write_text(json.dumps(u, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        vocab_units[u['id']] = u

if no_tr: print('WARN examples without translation:', len(no_tr), no_tr[:5])
unk = set(EXTRA) - used_extra
if unk: print('WARN examples for unknown words:', sorted(unk)[:40], len(unk))
lessons = json.load(open(APP / 'data/lessons/_index.json'))
order = json.load(open(SRC / 'order.json'))  # list of unit ids in course order
L = {l['id']: l for l in lessons}
for uid in order:
    if uid in L:
        l = L[uid]; course_units.append({'id': uid, 'kind': 'grammar', 'level': l['level'], 'title': l['title'], 'titleRu': l.get('titleRu', ''), 'file': 'lessons/' + uid + '.json'})
    elif uid in vocab_units:
        v = vocab_units[uid]; course_units.append({'id': uid, 'kind': 'vocab', 'level': v['level'], 'title': v['title'], 'titleRu': v.get('titleRu', ''), 'file': 'vocab/' + uid + '.json', 'n': len(v['words'])})
    else:
        print('WARN missing unit', uid)
missing = (set(L) | set(vocab_units)) - set(order)
if missing: print('WARN not in order:', sorted(missing))

verb_sets = json.load(open(SRC / 'verbsets.json'))
course = {'version': 1, 'units': course_units, 'verbSets': verb_sets['sets'], 'verbSetNames': verb_sets['names']}
(APP / 'data/course.json').write_text(json.dumps(course, ensure_ascii=False, indent=0), encoding='utf-8')
g = sum(1 for u in course_units if u['kind'] == 'grammar'); v = sum(1 for u in course_units if u['kind'] == 'vocab')
nw = sum(len(vocab_units[u['id']]['words']) for u in course_units if u['kind'] == 'vocab')
print(f'course: {len(course_units)} units ({g} grammar, {v} vocab, {nw} words)')
