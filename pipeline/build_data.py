"""Construye public/data.json para el aplicativo de planta.

Entradas (todas agregadas, sin datos personales):
  data/raw/*.csv                      -> extracciones de Redshift (ver sql/)
  data/people/MEX/planta_mensual_cocina.csv, retiros_mensuales_bitacora.csv
  data/people/COL|PER/activos_retiros_mensual.csv
  data/raw/autorizada_avatar_col_per.csv
  config/capacity_models.json
Uso: python pipeline/build_data.py --corte 2026-11-25
"""
import csv, json, sys, collections, datetime, calendar, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
CORTE = datetime.date.fromisoformat(sys.argv[sys.argv.index('--corte') + 1]) if '--corte' in sys.argv else datetime.date.today() - datetime.timedelta(days=1)

def rd(path):
    with open(P(path), encoding='utf-8') as f:
        return list(csv.DictReader(f))
def num(x):
    try: return float(x)
    except (TypeError, ValueError): return None

# Homologación de kitchen_id que vienen de People con otro formato
FIX_ID = {'53 Londres': '53 LONDRES', '57 - Queretaro Centro': '57 QUERETARO CENTRO',
          'LIDICE (sin kitchen_id)': '59 PLAZA LIDICE'}
fix = lambda k: FIX_ID.get(k, k)

# ---------------- catálogo ----------------
kitchens = {}
for r in rd('data/raw/kitchens.csv'):
    if r['city'] == 'Corporativo':
        continue
    kitchens[r['kitchen_id']] = dict(id=r['kitchen_id'], name=r['name'], country=r['country'], city=r['city'],
                                     type=r['type'], status=r['status'], tier=num(r['tier']))

rows = {}  # (country, period, kitchen) -> dict
def row(c, m, k):
    key = (c, m, k)
    if key not in rows:
        rows[key] = dict(c=c, m=m, k=k)
    return rows[key]

# ---------------- volumen ----------------
for r in rd('data/raw/volumen.csv'):
    x = row(r['country'], r['order_month'], r['kitchen_id'])
    x.update(platos=int(r['platos']), pedidos=int(r['pedidos']), dias=int(r['dias']))

# ---------------- IF ----------------
for r in rd('data/raw/if.csv'):
    x = row(r['country'], r['m'], r['kitchen_id'])
    x.update(if_ord=int(r['ordenes']), if_quejas=int(r['quejas']))

# ---------------- turnos / horas extra ----------------
for r in rd('data/raw/turnos.csv'):
    if r['kitchen_id'] not in kitchens:
        continue
    x = row(r['country'], r['m'], r['kitchen_id'])
    x.update(horas=int(r['horas']), extras=int(r['extras']), extras_falta=int(r['extras_falta']))

# ---------------- GMV por cocina (de marca) ----------------
brand_cm = collections.defaultdict(lambda: [0, 0.0])
brand_km = collections.defaultdict(lambda: [0, 0.0])
gmv_k = collections.defaultdict(float)
for r in rd('data/raw/marca.csv'):
    g = num(r['gmv']) or 0.0; p = int(r['pedidos'])
    gmv_k[(r['country'], r['order_month'], r['kitchen_id'])] += g
    b = brand_cm[(r['country'], r['order_month'], r['brand'])]; b[0] += p; b[1] += g
    b = brand_km[(r['country'], r['order_month'], r['kitchen_id'], r['brand'])]; b[0] += p; b[1] += g
for (c, m, k), g in gmv_k.items():
    if (c, m, k) in rows:
        rows[(c, m, k)]['gmv'] = round(g)

# ---------------- People MEX ----------------
for r in rd('data/people/MEX/planta_mensual_cocina.csv'):
    k = fix(r['kitchen_id'])
    if r['period'] < '2026-01-01':  # corte 29-dic-25 = semana 1 de 2026; se usa como enero si falta
        continue
    x = row('MEX', r['period'], k)
    x.update(aut=num(r['planta_autorizada']), act=num(r['personal_actual']), vac=num(r['vacantes_total']),
             vac_ft=num(r['vacantes_ft']), vac_mt=num(r['vacantes_mt']), aut_src='people', act_src='people',
             corte_people=r['corte_semana'])
for r in rd('data/people/MEX/retiros_mensuales_bitacora.csv'):
    k = fix(r['kitchen_id'])
    if k == '101-ADMIN CDMX': continue
    x = row('MEX', r['period'], k)
    x['retiros'] = x.get('retiros', 0) + int(r['retiros'])
    if 'VOLUNT' in r['tipo_baja'] and 'INVOL' not in r['tipo_baja']:
        x['ret_vol'] = x.get('ret_vol', 0) + int(r['retiros'])

# ---------------- People COL / PER ----------------
mapeo_pc = {}
for c in ('COL', 'PER'):
    for r in rd(f'data/people/{c}/activos_retiros_mensual.csv'):
        x = row(c, r['period'], r['kitchen_id'])
        a = num(r['personal_activo'])
        if a is not None:
            x['act'] = (x.get('act') or 0) + a; x['act_src'] = 'people'
        x['retiros'] = x.get('retiros', 0) + int(float(r['retiros'] or 0))
        if r['mapeo'] != 'ok':
            mapeo_pc[r['kitchen_id']] = r['cc_people']
aut_avatar = {}
for r in rd('data/raw/autorizada_avatar_col_per.csv'):
    aut_avatar[r['kitchen_id']] = (r['country'], int(r['planta_autorizada']), r['ultima_modificacion'][:7] + '-01', r['area_name'])
    if r['kitchen_id'] in kitchens:
        kitchens[r['kitchen_id']]['area'] = r['area_name']
# La autorizada de Avatar no tiene histórico: la foto vigente se aplica desde el mes del último
# cambio global de la planta (abr-2026) para no mezclar meses con cobertura parcial.
months_all = sorted({k[1] for k in rows})
desde_global = max(v[2] for v in aut_avatar.values())
for kid, (c, aut, desde, area) in aut_avatar.items():
    for m in months_all:
        if m >= desde_global:
            x = row(c, m, kid); x['aut'] = aut; x['aut_src'] = 'avatar'

# ---------------- días del mes / parcial ----------------
for x in rows.values():
    y, mo = int(x['m'][:4]), int(x['m'][5:7])
    dim = calendar.monthrange(y, mo)[1]
    x['dias_mes'] = dim
    if y == CORTE.year and mo == CORTE.month:
        x['parcial'] = True; x['dias_trans'] = CORTE.day
    else:
        x['dias_trans'] = dim
    if x['k'] in kitchens:
        x['city'] = kitchens[x['k']]['city']

# Excluir filas que no son cocinas/CP conocidas y no tienen nada
out_rows = [x for x in rows.values() if x['k'] in kitchens and x['m'] <= CORTE.strftime('%Y-%m-01')]
out_rows.sort(key=lambda x: (x['c'], x['m'], x['k']))
unknown = sorted({(x['c'], x['k']) for x in rows.values() if x['k'] not in kitchens})

canal = [dict(c=r['country'], m=r['order_month'], canal=r['canal'], pedidos=int(r['pedidos']), platos=int(r['platos']))
         for r in rd('data/raw/canal.csv')]
marca = [dict(c=c, m=m, marca=b, pedidos=v[0], gmv=round(v[1])) for (c, m, b), v in brand_cm.items()]
# top 8 marcas por cocina-mes
tmp = collections.defaultdict(list)
for (c, m, k, b), v in brand_km.items():
    tmp[(c, m, k)].append((v[0], b, v[1]))
marca_k = []
for (c, m, k), lst in tmp.items():
    for p, b, g in sorted(lst, reverse=True)[:8]:
        marca_k.append(dict(c=c, m=m, k=k, marca=b, pedidos=p))

models = json.load(open(P('config/capacity_models.json'), encoding='utf-8'))

# ---------------- calidad de datos ----------------
quality = []
def q(level, country, msg): quality.append(dict(nivel=level, pais=country, msg=msg))
q('alta', 'MEX', 'Planta autorizada en Avatar/Redshift congelada desde 28-abr-2026 (320). Se usa el reporte semanal de People (371 al 23-nov-2026).')
q('alta', 'COL', 'El Informe de Rotación de People no trae planta autorizada. Se usa Avatar (sin histórico; último cambio entre oct-2025 y abr-2026 según cocina). 243 autorizadas vs 248 activos.')
q('alta', 'PER', 'El Informe de Rotación de People no trae planta autorizada. Se usa Avatar (sin histórico). 38 autorizadas vs 41 activos.')
q('media', 'COL', 'Activos de People disponibles ene–oct 2026; noviembre aún no reportado.')
q('media', 'PER', 'Activos de People disponibles ene–oct 2026; noviembre aún no reportado.')
q('media', 'MEX', 'Activos de People desde ene-2026 (corte semanal). Oct–dic 2025 sin planta.')
for kid, cc in mapeo_pc.items():
    q('media', kitchens.get(kid, {}).get('country', ''), f'Mapeo por confirmar: centro de costo People "{cc}" asignado a {kid}.')
for c, k in unknown:
    q('baja', c, f'Cocina sin catálogo en Redshift: {k} (excluida).')
q('media', 'TODOS', f'Mes en curso parcial: ventas hasta {CORTE.isoformat()}. Los platos se proyectan a mes completo (run-rate) para el requerimiento.')
q('media', 'TODOS', 'IF de los últimos ~3 días incompleto (reviews llegan tarde).')
q('media', 'COL', 'Puntos físicos (Calle 109, Arrecife, Chicó, Plaza Claro, Salvio, Titán, Santafé…) no usan el modelo de requerimiento de cocinas delivery: se muestran con planta pero sin requerido.')
q('baja', 'TODOS', 'Platos = unidades principales de pedidos Finalized (el Excel incluía cancelados: +0,5–0,8 %).')

data = dict(
    meta=dict(generado=datetime.datetime.now().isoformat(timespec='minutes'), corte_ventas=CORTE.isoformat(),
              fuentes=dict(ventas='Redshift fdgy_views.orders_consolidado + order_items',
                           if_='Redshift fdgy_views.ontime_infull_order',
                           horas='Redshift fdgy_views.shifts',
                           planta_mex='People – Reporte People México 2026 (Data Vacantes MX, Bitácora 2026)',
                           planta_col='People – Informe de Rotación Cocinas Col 2026 + Avatar (autorizada)',
                           planta_per='People – Informe de Rotación Cocinas Perú 2026 + Avatar (autorizada)'),
              people_mex_resumen=[
                  dict(ciudad='CDMX', aut=209, act=202, vac=16, adic=16),
                  dict(ciudad='GDL', aut=57, act=50, vac=6, adic=8),
                  dict(ciudad='MTY', aut=65, act=63, vac=4, adic=10),
                  dict(ciudad='MERIDA', aut=18, act=17, vac=1, adic=3),
                  dict(ciudad='PUEBLA', aut=14, act=16, vac=0, adic=3),
                  dict(ciudad='QRO', aut=8, act=6, vac=1, adic=1)]),
    models=models, kitchens=list(kitchens.values()), rows=out_rows, canal=canal, marca=marca, marca_k=marca_k,
    quality=quality)

os.makedirs(P('public'), exist_ok=True)
with open(P('public', 'data.json'), 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
print('rows', len(out_rows), 'kitchens', len(kitchens), 'unknown', unknown, 'bytes', os.path.getsize(P('public', 'data.json')))
