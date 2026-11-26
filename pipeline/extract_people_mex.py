"""Extrae planta mensual y retiros de México desde el "Reporte People México 2026" (descargado como .xlsx).
Uso: python pipeline/extract_people_mex.py <reporte_people_mexico.xlsx>
Hojas usadas: "Data Vacantes MX" (cortes semanales) y "Bitacora 2026" (solo fechas de baja y cocina).
Solo se guardan conteos agregados: ningún dato personal sale del archivo."""
import sys, csv, collections, unicodedata, openpyxl, warnings
warnings.filterwarnings('ignore')
def norm(s):
    s = unicodedata.normalize('NFKD', str(s)).encode('ascii', 'ignore').decode().upper().strip()
    return ' '.join(s.split())
num = lambda x: x if isinstance(x, (int, float)) else 0
wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)
B = [r for r in list(wb['Bitacora 2026'].iter_rows(values_only=True))[1:] if r[2]]
# columnas Bitácora: 5 Ubicación, 33 Fecha de Baja, 35 Tipo de baja, 83 Dimensión 1 (= kitchen_id)
m = {}
for r in B: m.setdefault(norm(r[5]), collections.Counter())[r[83]] += 1
mp = {k: v.most_common(1)[0][0] for k, v in m.items()}
for k, v in {'SANTA TERE': '21 SANTA TERESITA', 'ZONA TEC': '13 TEC', 'MTY CENTRO': '39 MONTERREY CENTRO', 'ESTADIO JALISCO': '45 ESTADIO',
             'CD JUDICIAL': '26 CIUDAD JUDICIAL', 'LIDICE': '59 PLAZA LIDICE', 'TOLUCA': '60 TOLUCA CENTRO', 'QUERETARO CENTRO': '57 QUERETARO CENTRO',
             'INTERLOMAS': '54 CENTR INTERLOMAS', 'LONDRES': '53 LONDRES'}.items():
    mp[k] = v
kid = lambda n: mp.get(norm(n), 'SIN MAPEO:' + str(n))
V = [r for r in list(wb['Data Vacantes MX'].iter_rows(values_only=True))[1:] if r[2]]
seen, rows = set(), []
for r in V:
    key = (r[2], r[3], r[4], r[5])
    if key not in seen: seen.add(key); rows.append(r)
with open('data/people/MEX/planta_semanal_cocina_cargo.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['country','fecha_registro','semana','ciudad','cocina_people','kitchen_id','cargo','clasificacion','planta_autorizada','personal_actual','vacantes_total','vacantes_ft','vacantes_mt','retiros_mes','ingresos_semana','retiros_semana'])
    for r in rows: w.writerow(['MEX', r[2].date(), r[0], r[6], str(r[5]).strip(), kid(r[5]), r[3], r[4], num(r[7]), num(r[8]), num(r[10]), num(r[19]), num(r[20]), num(r[13]), num(r[14]), num(r[15])])
last = {}
for f_ in sorted({r[2] for r in rows}): last[(f_.year, f_.month)] = f_
agg = collections.defaultdict(lambda: [0] * 6)
for (y, mo), f_ in last.items():
    for r in rows:
        if r[2] == f_:
            a = agg[(f'{y}-{mo:02d}-01', f_.date(), kid(r[5]), r[6])]
            for j, c in enumerate([7, 8, 10, 19, 20, 13]): a[j] += num(r[c])
with open('data/people/MEX/planta_mensual_cocina.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['country','period','corte_semana','kitchen_id','ciudad','planta_autorizada','personal_actual','vacantes_total','vacantes_ft','vacantes_mt','retiros_mes_reportado'])
    for k in sorted(agg): w.writerow(['MEX', *k, *agg[k]])
ret = collections.Counter()
for r in B:
    if r[33]: ret[(r[33].strftime('%Y-%m-01'), r[83], str(r[35]).strip())] += 1
with open('data/people/MEX/retiros_mensuales_bitacora.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['country','period','kitchen_id','tipo_baja','retiros'])
    for k in sorted(ret): w.writerow(['MEX', *k, ret[k]])
print('cortes', len(last), 'filas', len(rows), 'sin mapeo', sorted({kid(r[5]) for r in rows if kid(r[5]).startswith('SIN')}))
