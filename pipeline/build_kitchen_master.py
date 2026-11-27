"""Genera data/kitchen_master.json desde la hoja "Kitchen List" del archivo "Excellence | Maestro de KPIs".
Uso: python pipeline/build_kitchen_master.py <kitchen_list.csv>
(Archivo → Descargar → CSV con la hoja Kitchen List activa.)
Solo guarda país, ciudad, estado, kitchen_id y tipo (Cocina / CP / Punto Físico / Cinnabon)."""
import csv, json, sys, os, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAIS = {'México': 'MEX', 'Colombia': 'COL', 'Perú': 'PER'}
rows = list(csv.reader(open(sys.argv[1], encoding='utf-8')))
h = rows[0]
iP, iC, iS, iK, iCC, iT = h.index('País'), h.index('Ciudad'), h.index('Status'), h.index('Kitchen_id'), h.index('Cocina/CP'), h.index('Tipo')
out = {}
for r in rows[1:]:
    k = r[iK].strip()
    if not k: continue
    tipo = (r[iT] or r[iCC]).strip()
    tipo = {'NA': 'Otro', '': 'Otro'}.get(tipo, tipo)
    out[k] = dict(country=PAIS.get(r[iP], r[iP]), ciudad=r[iC], status=r[iS], tipo=tipo)
data = dict(generado=datetime.date.today().isoformat(), fuente='Excellence | Maestro de KPIs · Kitchen List',
            excluir=['Punto Físico', 'Cinnabon', 'Otro'], kitchens=out)
json.dump(data, open(os.path.join(ROOT, 'data', 'kitchen_master.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
from collections import Counter
print(len(out), Counter(v['tipo'] for v in out.values()))
