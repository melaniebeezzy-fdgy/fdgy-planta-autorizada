"""Extrae planta semanal y mensual de Colombia desde el "Reporte People Colombia 2026" (.xlsx).
Uso: python pipeline/extract_people_col.py <reporte_people_colombia.xlsx>
Hoja usada: "Data Vacantes CO" (cortes semanales por punto y cargo). Solo conteos agregados."""
import sys, csv, collections, unicodedata, openpyxl, warnings
warnings.filterwarnings('ignore')
def norm(s):
    s = unicodedata.normalize('NFKD', str(s)).encode('ascii', 'ignore').decode().upper().strip()
    return ' '.join(s.split())
MAP = {'ACOPIO MED': '09 ACOPIO MED', 'ACOPIO BOG': '04 ACOPIO BOG', 'ANDES': '08 ANDES', 'ARKADIA': '63 ARKADIA', 'ARRECIFE': '69 ARRECIFE',
       'AVOCALIA CHICO': '50 CHICO', 'BARRANQUILLA NTE': '32 BARRANQUILLA', 'BELLO': '18 BELLO', 'BUCARAMANGA': '42 CABECERA',
       'CALLE 93 (CASTELLANA)': '02 PARQUE 93', 'CALLE180 (VILLA DEL PRADO)': '36 VILLA DEL PRADO', 'CARTAGENA': '33 CARTAGENA',
       'CEDRITOS': '71 CEDRITOS', 'CHAPINERO': '03 CHAPINERO', 'CHIA': '13 CHIA', 'COLINA': '06 COLINA', 'CONECTA': '68 CONECTA CALLE 26',
       'ENGATIVA': '15 ENGATIVA', 'ENVIGADO': '14 ENVIGADO', 'FONTANAR': '62 FONTANAR', 'INGENIO': '46 INGENIO', 'ITAGUI': '29 ITAGUI',
       'KENEDDY': '38 KENNEDY', 'KENNEDY': '38 KENNEDY', 'LAURELES': '12 LAURELES', 'MANILA': '11 MANILA', 'NUEVO BARRANQUILLA': '74 RIOMAR',
       'PEREIRA': '28 PEREIRA', 'PLAZA CLARO AVOCALIA': '67 PLAZA CLARO COURT', 'PLAZA CLARO CINNABON': '66 PLAZA CLARO CINNA',
       'PUNTO 109 AVOCALIA': '65 CALLE 109', 'RIOMAR': '74 RIOMAR', 'SABANETA': '73 SABANETA', 'SALVIO': '39 SALVIO',
       'SAN FERNANDO': '24 SAN FERNANDO', 'SANTA MONICA': '22 SANTA MONICA', 'SANTAFE': '56 SANTAFE BOG', 'SANTAFE MED': '57 SANTAFE MED',
       'TITAN': '55 TITAN', 'USAQUEN': '01 USAQUEN', 'VERAGUAS': '45 VERAGUAS', 'VIVA MED': '58 VIVA MED', 'WE WORK': '72 WE WORK'}
kid = lambda n: MAP.get(norm(n), 'SIN MAPEO:' + str(n))
num = lambda x: x if isinstance(x, (int, float)) else 0
CITY = lambda c: str(c).strip().title()
wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)
V = [r for r in list(wb['Data Vacantes CO'].iter_rows(values_only=True))[1:] if r[2]]
seen, rows = set(), []
for r in V:
    key = (r[2], r[3], r[4], norm(r[5]))
    if key not in seen: seen.add(key); rows.append(r)
# columnas: 0 Semana 2 Fecha 3 Cargo 4 Clasificación 5 Punto 6 Ciudad 7 Autorizada 8 Actual 10 Vacantes 13 Retiros mes 14 Ingresos sem 15 Retiros sem 18 Vac FT 19 Vac MT
with open('data/people/COL/planta_semanal_cocina_cargo.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['country','fecha_registro','semana','ciudad','cocina_people','kitchen_id','cargo','clasificacion','planta_autorizada','personal_actual','vacantes_total','vacantes_ft','vacantes_mt','retiros_mes','ingresos_semana','retiros_semana'])
    for r in rows: w.writerow(['COL', r[2].date(), r[0], CITY(r[6]), str(r[5]).strip(), kid(r[5]), str(r[3]).strip(), r[4], num(r[7]), num(r[8]), num(r[10]), num(r[18]), num(r[19]), num(r[13]), num(r[14]), num(r[15])])
last = {}
for f_ in sorted({r[2] for r in rows}): last[(f_.year, f_.month)] = f_
agg = collections.defaultdict(lambda: [0] * 6)
for (y, mo), f_ in last.items():
    for r in rows:
        if r[2] == f_:
            a = agg[(f'{y}-{mo:02d}-01', f_.date(), kid(r[5]), CITY(r[6]))]
            for j, c in enumerate([7, 8, 10, 18, 19, 13]): a[j] += num(r[c])
with open('data/people/COL/planta_mensual_cocina.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['country','period','corte_semana','kitchen_id','ciudad','planta_autorizada','personal_actual','vacantes_total','vacantes_ft','vacantes_mt','retiros_mes_reportado'])
    for k in sorted(agg): w.writerow(['COL', *k, *agg[k]])
sin = sorted({kid(r[5]) for r in rows if kid(r[5]).startswith('SIN')})
print('cortes', len(last), 'filas', len(rows), 'sin mapeo', sin)
