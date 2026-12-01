/**
 * Genera public/data.json (respaldo estático) con la MISMA lógica de la API, a partir de los CSV de data/raw/.
 * Uso: node scripts/build_static.js 2026-11-25
 */
'use strict';
const fs = require('fs'), path = require('path');
const { buildData } = require('../lib/build');
const { TIEMPOS, FRANJA_CORTE_H } = require('../lib/queries');
const ROOT = path.join(__dirname, '..');
function csv(file) {
  const txt = fs.readFileSync(path.join(ROOT, 'data/raw', file), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  const parse = line => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  const head = parse(txt[0]);
  return txt.slice(1).map(l => { const v = parse(l); return Object.fromEntries(head.map((h, i) => [h, v[i] === '' ? null : v[i]])); });
}
const corte = process.argv[2];
if (!corte) { console.error('Uso: node scripts/build_static.js YYYY-MM-DD'); process.exit(1); }
const marca = csv('marca.csv');
// marca_c y marca_k a partir del detalle por cocina (equivale a las consultas de la API)
const mc = new Map(), mk = new Map();
for (const r of marca) {
  const a = `${r.country}|${r.order_month}|${r.brand}`; const x = mc.get(a) || { country: r.country, order_month: r.order_month, brand: r.brand, pedidos: 0, gmv: 0 };
  x.pedidos += +r.pedidos; x.gmv += +(r.gmv || 0); mc.set(a, x);
  const b = `${r.country}|${r.order_month}|${r.kitchen_id}`; const l = mk.get(b) || []; l.push(r); mk.set(b, l);
}
const marca_k = [];
for (const l of mk.values()) {
  const g = l.reduce((s, r) => s + +(r.gmv || 0), 0);
  l.sort((a, b) => b.pedidos - a.pedidos).slice(0, 8).forEach(r => marca_k.push({ ...r, gmv_k: g }));
}
const raw = { kitchens: csv('kitchens.csv'), volumen: csv('volumen.csv'), if: csv('if.csv'), turnos: csv('turnos.csv'), canal: csv('canal.csv'),
  marca_c: [...mc.values()], marca_k, autorizada: csv('autorizada_avatar_col_per.csv'),
  activos: csv('avatar_activos.csv'), activos_split: csv('avatar_activos_split.csv'), retiros: csv('avatar_retiros.csv'),
  franjas: csv('franjas.csv'), recargos: csv('recargos.csv'), platos_marca: csv('platos_marca.csv'), tiempos_marca: csv('tiempos_marca.csv') };
const people = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/people.json'), 'utf8'));
const models = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/capacity_models.json'), 'utf8'));
const master = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/kitchen_master.json'), 'utf8'));
const data = buildData(raw, people, models, corte, { origen: 'estatico', tiempos_cfg: TIEMPOS, franja_corte_h: FRANJA_CORTE_H }, master);
fs.writeFileSync(path.join(ROOT, 'public/data.json'), JSON.stringify(data));
console.log('rows', data.rows.length, 'kitchens', data.kitchens.length, 'bytes', fs.statSync(path.join(ROOT, 'public/data.json')).size);
