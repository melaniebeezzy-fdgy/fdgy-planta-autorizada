"""Genera data/people.json: planta de People agregada por país, mes y cocina (sin datos personales).
La API (/api/data) lo combina con lo que lee en vivo de Redshift.
Entradas: data/people/MEX/*.csv (extract_people_mex.py) y data/people/COL|PER/*.csv (extract_people_col_per.py).
Uso: python pipeline/build_people.py"""
import csv, json, os, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
def rd(p):
    with open(P(p), encoding='utf-8') as f: return list(csv.DictReader(f))
def num(x):
    try: return float(x)
    except (TypeError, ValueError): return None
FIX_ID = {'53 Londres': '53 LONDRES', '57 - Queretaro Centro': '57 QUERETARO CENTRO', 'LIDICE (sin kitchen_id)': '59 PLAZA LIDICE'}
fix = lambda k: FIX_ID.get(k, k)
rows = {}
def row(c, m, k):
    return rows.setdefault((c, m, k), dict(c=c, m=m, k=k))
for r in rd('data/people/MEX/planta_mensual_cocina.csv'):
    if r['period'] < '2026-01-01': continue          # corte 29-dic-25 = semana 1 de 2026
    row('MEX', r['period'], fix(r['kitchen_id'])).update(
        aut=num(r['planta_autorizada']), act=num(r['personal_actual']), vac=num(r['vacantes_total']),
        vac_ft=num(r['vacantes_ft']), vac_mt=num(r['vacantes_mt']), aut_src='people', act_src='people', corte_people=r['corte_semana'])
for r in rd('data/people/MEX/retiros_mensuales_bitacora.csv'):
    k = fix(r['kitchen_id'])
    if k == '101-ADMIN CDMX': continue
    x = row('MEX', r['period'], k); x['retiros'] = x.get('retiros', 0) + int(r['retiros'])
    if 'VOLUNT' in r['tipo_baja'] and 'INVOL' not in r['tipo_baja']:
        x['ret_vol'] = x.get('ret_vol', 0) + int(r['retiros'])
# COL: planta autorizada, activa y vacantes del Reporte People Colombia (Data Vacantes CO, cortes semanales)
for r in rd('data/people/COL/planta_mensual_cocina.csv'):
    if r['period'] < '2026-01-01': continue
    x = row('COL', r['period'], r['kitchen_id'])
    for f_, col in (('aut', 'planta_autorizada'), ('act', 'personal_actual'), ('vac', 'vacantes_total'), ('vac_ft', 'vacantes_ft'), ('vac_mt', 'vacantes_mt')):
        x[f_] = (x.get(f_) or 0) + num(r[col])
    x.update(aut_src='people', act_src='people', corte_people=r['corte_semana'])
# Retiros COL/PER y activos PER: Informes de Rotación
mapeo = {}
for c in ('COL', 'PER'):
    for r in rd(f'data/people/{c}/activos_retiros_mensual.csv'):
        x = row(c, r['period'], r['kitchen_id'])
        a = num(r['personal_activo'])
        if c == 'PER' and a is not None: x['act'] = (x.get('act') or 0) + a; x['act_src'] = 'people'
        x['retiros'] = x.get('retiros', 0) + int(float(r['retiros'] or 0))
        if r['mapeo'] != 'ok': mapeo[r['kitchen_id']] = r['cc_people']
out = dict(
    generado=datetime.datetime.now().isoformat(timespec='minutes'),
    ultimo_mes={c: max(r['m'] for r in rows.values() if r['c'] == c and r.get('act') is not None) for c in ('MEX', 'COL', 'PER')},
    mex_resumen=[dict(ciudad='CDMX', aut=209, act=202, vac=16, adic=16), dict(ciudad='GDL', aut=57, act=50, vac=6, adic=8),
                 dict(ciudad='MTY', aut=65, act=63, vac=4, adic=10), dict(ciudad='MERIDA', aut=18, act=17, vac=1, adic=3),
                 dict(ciudad='PUEBLA', aut=14, act=16, vac=0, adic=3), dict(ciudad='QRO', aut=8, act=6, vac=1, adic=1)],
    mapeo_por_confirmar=mapeo,
    aut_avatar=['PER'],   # países sin planta autorizada de People: se usa Avatar
    col_resumen=[dict(ciudad='Barranquilla', aut=18, act=19, vac=-1, adic=0), dict(ciudad='Bogotá', aut=133, act=143, vac=-10, adic=11),
                 dict(ciudad='Bucaramanga', aut=8, act=9, vac=-1, adic=0), dict(ciudad='Cali', aut=20, act=16, vac=4, adic=0),
                 dict(ciudad='Cartagena', aut=7, act=13, vac=-6, adic=6), dict(ciudad='Medellín', aut=63, act=59, vac=4, adic=1),
                 dict(ciudad='Pereira', aut=5, act=5, vac=0, adic=0)],
    rows=sorted(rows.values(), key=lambda x: (x['c'], x['m'], x['k'])))
with open(P('data', 'people.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print('people rows', len(out['rows']), out['ultimo_mes'])
