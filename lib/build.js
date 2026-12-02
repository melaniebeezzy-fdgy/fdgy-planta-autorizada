/**
 * Arma el objeto que consume el frontend a partir de:
 *   raw    -> resultados de Redshift (ver lib/queries.js), arrays de objetos
 *   people -> data/people.json (planta de People, agregada)
 *   models -> config/capacity_models.json
 *   corte  -> 'YYYY-MM-DD', último día con ventas cerradas
 * Función pura: se usa igual en la API (/api/data) y en el build estático (scripts/build_static.js).
 */
'use strict';

const num = x => (x === null || x === undefined || x === '' || isNaN(Number(x))) ? null : Number(x);
const int = x => { const v = num(x); return v == null ? null : Math.round(v); };
const ym = d => String(d).slice(0, 10);                       // fecha/timestamp -> 'YYYY-MM-DD'
const monthStart = d => ym(d).slice(0, 7) + '-01';
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// Ubicaciones que no son cocinas de producción de platos (acopios): fuera del análisis de planta
const EXCLUIR_ID = /ACOPIO/i;
// Decisiones del equipo (no vienen del Maestro): ubicaciones que se sacan del análisis
const EXCLUIR_MANUAL = { '67 PLAZA CLARO COURT': 'inactiva' };

const SPLITS = require('../config/kitchen_splits.json');
const HORARIOS = require('../config/horarios_operacion.json');

function buildData(raw, people, models, corte, meta = {}, master = { kitchens: {}, excluir: [] }) {
  const kitchens = {};
  for (const r of raw.kitchens) {
    if (r.city === 'Corporativo') continue;
    kitchens[r.kitchen_id] = { id: r.kitchen_id, name: r.name, country: r.country, city: r.city, type: r.type, status: r.status, tier: num(r.tier) };
  }
  // Clasificación de cada ubicación según el Maestro de KPIs (Kitchen List): Cocina / CP / Punto Físico / Cinnabon
  const excluidas = [], inferidas = [];
  for (const k of Object.values(kitchens)) {
    const m = master.kitchens?.[k.id];
    if (m) { k.tipo = m.tipo; k.tipo_src = 'maestro'; if (m.status) k.status = m.status; }
    else {
      k.tipo = k.type === 'PRODUCTION_CENTER' ? 'CP' : (/EVENTOS|CORP/i.test(k.id) ? 'Otro' : 'Cocina');
      k.tipo_src = 'inferido';
    }
    const motivo = EXCLUIR_MANUAL[k.id] || ((master.excluir || []).includes(k.tipo) || EXCLUIR_ID.test(k.id) ? k.tipo : k.tipo === 'CP' ? 'CP' : k.status !== 'ACTIVE' ? 'inactiva' : null);
    if (motivo) { excluidas.push(`${k.id} (${motivo})`); delete kitchens[k.id]; }
    else if (k.tipo_src === 'inferido' && k.status === 'ACTIVE') inferidas.push(`${k.id} → ${k.tipo}`);
  }
  const rows = new Map();
  const row = (c, m, k) => { const key = `${c}|${m}|${k}`; if (!rows.has(key)) rows.set(key, { c, m, k }); return rows.get(key); };

  for (const r of raw.volumen) Object.assign(row(r.country, monthStart(r.order_month), r.kitchen_id), { platos: int(r.platos), pedidos: int(r.pedidos), dias: int(r.dias) });
  for (const r of raw.if) Object.assign(row(r.country, monthStart(r.m), r.kitchen_id), { if_ord: int(r.ordenes), if_quejas: int(r.quejas), ot_base: int(r.ot_base), ot_tarde: int(r.ot_tarde) });
  // Platos por franja (14 = lun AM, lun PM … dom PM) y nº de días con venta en cada una
  for (const r of raw.franjas || []) {
    if (!kitchens[r.kitchen_id]) continue;
    const p = String(r.p).split('|').map(Number), d = String(r.d).split('|').map(Number);
    if (p.length === 14 && d.length === 14) Object.assign(row(r.country, monthStart(r.order_month), r.kitchen_id), { fr: { p, d } });
  }
  // Participación de horas nocturnas (19:00–06:00) y de domingo/festivo por cocina (Colombia), para el costo de los recargos
  const recargos = {}; let rh = 0, rn = 0, rd = 0;
  for (const r of raw.recargos || []) {
    if (!kitchens[r.kitchen_id]) continue;
    const h = +r.horas || 0; if (!h) continue;
    recargos[r.kitchen_id] = { turnos: int(r.turnos), noche: +r.h_noche / h, dom: +r.h_dom_fest / h };
    rh += h; rn += +r.h_noche; rd += +r.h_dom_fest;
  }
  if (rh) recargos._pais = { turnos: Object.keys(recargos).length, noche: rn / rh, dom: rd / rh };
  for (const r of raw.turnos) {
    if (!kitchens[r.kitchen_id]) continue;
    Object.assign(row(r.country, monthStart(r.m), r.kitchen_id), { turnos: int(r.turnos), horas: int(r.horas), extras: int(r.extras), extras_falta: int(r.extras_falta) });
  }

  // Tiempos estándar por marca (cocción + empaque) y platos ponderados por complejidad
  const PT = (models.models.find(m => m.type === 'horas') || {}).params?.tiempos || {};
  const minOrd = PT.min_ordenes_marca ?? 100;
  const tm = (raw.tiempos_marca || []).map(r => ({ c: r.country, marca: r.brand, ordenes: int(r.ordenes), ordenes_ok: int(r.ordenes_ok),
    platos_ok: num(r.platos_ok) || 0, min_cook: num(r.min_cook) || 0, min_pack: num(r.min_pack) || 0, desde: r.desde, hasta: r.hasta }));
  // Marcas Turbo: su tiempo estándar NO es el propio (la preparación previa/MEP ocurre antes de la entrega y las castiga);
  // se usa el de su marca full service gemela (p. ej. "Avocalia Turbo" ← "Avocalia") o, si no hay, el promedio full service del país.
  const esTurbo = n => /turbo/i.test(n);
  const baseMarca = n => String(n).replace(/\([^)]*\)/g, ' ').replace(/turbo/ig, ' ').replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const tPais = {};
  for (const r of tm) { if (esTurbo(r.marca)) continue; const x = tPais[r.c] = tPais[r.c] || { ordenes: 0, ordenes_ok: 0, platos_ok: 0, min: 0, min_cook: 0, min_pack: 0 };
    x.ordenes += r.ordenes; x.ordenes_ok += r.ordenes_ok; x.platos_ok += r.platos_ok; x.min += r.min_cook + r.min_pack; x.min_cook += r.min_cook; x.min_pack += r.min_pack; }
  for (const x of Object.values(tPais)) { x.min_plato = x.platos_ok ? x.min / x.platos_ok : null; x.cook_ord = x.ordenes_ok ? x.min_cook / x.ordenes_ok : null; x.pack_ord = x.ordenes_ok ? x.min_pack / x.ordenes_ok : null; }
  const tStd = {}, gemelas = {};
  for (const r of tm) if (!esTurbo(r.marca)) gemelas[`${r.c}|${baseMarca(r.marca)}`] = r;
  for (const r of tm) {
    r.cook_ord = r.ordenes_ok ? r.min_cook / r.ordenes_ok : null; r.pack_ord = r.ordenes_ok ? r.min_pack / r.ordenes_ok : null;
    r.platos_orden = r.ordenes_ok ? r.platos_ok / r.ordenes_ok : null;
    r.min_plato = r.platos_ok ? (r.min_cook + r.min_pack) / r.platos_ok : null;
    r.usada = r.ordenes_ok >= minOrd && r.min_plato != null;
    r.factor = r.usada && tPais[r.c]?.min_plato ? r.min_plato / tPais[r.c].min_plato : 1;
    r.turbo = esTurbo(r.marca);
    if (r.turbo) {
      r.factor_propio = r.factor; r.min_plato_propio = r.min_plato;
      const g = gemelas[`${r.c}|${baseMarca(r.marca)}`];
      r.ref = g && g.usada ? g.marca : 'Promedio full service del país';
      r.usada = true; r.factor = g && g.usada && tPais[r.c]?.min_plato ? g.min_plato / tPais[r.c].min_plato : 1;
      tStd[`${r.c}|${r.marca}`] = r.factor;
    } else if (r.usada) tStd[`${r.c}|${r.marca}`] = r.factor;
    delete r.min_cook; delete r.min_pack;
  }
  const pond = new Map();
  for (const r of raw.platos_marca || []) {
    const key = `${r.country}|${monthStart(r.m)}|${r.kitchen_id}`, p = num(r.platos) || 0, f = tStd[`${r.country}|${r.brand}`];
    const x = pond.get(key) || { pond: 0, fb: 0 }; x.pond += p * (f ?? 1); if (f == null) x.fb += p; pond.set(key, x);
  }
  for (const [key, x] of pond) if (rows.has(key)) Object.assign(rows.get(key), { platos_pond: Math.round(x.pond), platos_sin_std: Math.round(x.fb) });

  // Cocinas con dos equipos (p. ej. San Isidro: cocina + sushi): platos por equipo (marcas) y activos por cargo (Avatar)
  const splits = {};
  for (const [kid, cfg] of Object.entries(SPLITS)) {
    if (kid.startsWith('_') || !kitchens[kid]) continue;
    splits[kid] = { cocina: { label: cfg.cocina.label, min: cfg.cocina.min_sugerida ?? 1 }, sushi: { label: cfg.sushi.label, min: cfg.sushi.min_sugerida ?? 1, marcas: cfg.sushi.marcas, cargos: cfg.sushi.cargos } };
    const marcasS = new Set(cfg.sushi.marcas.map(s => s.toLowerCase()));
    const sp = new Map();
    for (const r of raw.platos_marca || []) {
      if (r.kitchen_id !== kid) continue;
      const key = `${r.country}|${monthStart(r.m)}`, p = num(r.platos) || 0, f = tStd[`${r.country}|${r.brand}`] ?? 1;
      const x = sp.get(key) || { sp: 0, sw: 0 }; if (marcasS.has(String(r.brand).toLowerCase())) { x.sp += p; x.sw += p * f; } sp.set(key, x);
    }
    for (const [key, x] of sp) { const rr = rows.get(`${key}|${kid}`); if (rr) rr.sp = { platos: Math.round(x.sp), pond: Math.round(x.sw) }; }
    for (const r of raw.activos_split || []) {
      if (r.kitchen_id !== kid) continue;
      const rr = rows.get(`${r.country}|${monthStart(r.m)}|${kid}`); if (rr) rr.sp = Object.assign(rr.sp || { platos: 0, pond: 0 }, { act: int(r.activos_sushi) });
    }
  }

  // Horario de operación (plataforma): horas abiertas por semana de cada estación, para la carga fija del modelo
  const horarios = {};
  const hh = t => { const [h, m] = String(t).split(':'); return +h + (+m || 0) / 60; };
  for (const [kid, cfg] of Object.entries(HORARIOS.cocinas || {})) {
    if (!kitchens[kid]) continue;
    const eqs = {};
    for (const [eq, dias] of Object.entries(cfg.equipos)) eqs[eq] = Object.entries(dias).reduce((s, [d, [ini, fin]]) => s + d.split('-').length * (hh(fin) - hh(ini)), 0);
    horarios[kid] = { horas_sem: Object.values(eqs).reduce((s, v) => s + v, 0), equipos: eqs, detalle: cfg.equipos };
  }

  // marcas y GMV
  const marca = raw.marca_c.map(r => ({ c: r.country, m: monthStart(r.order_month), marca: r.brand, pedidos: int(r.pedidos), gmv: int(r.gmv) }));
  const marca_k = [];
  const gmvK = new Map();
  for (const r of raw.marca_k) {
    const m = monthStart(r.order_month);
    marca_k.push({ c: r.country, m, k: r.kitchen_id, marca: r.brand, pedidos: int(r.pedidos) });
    gmvK.set(`${r.country}|${m}|${r.kitchen_id}`, int(r.gmv_k));
  }
  for (const [key, g] of gmvK) if (rows.has(key)) rows.get(key).gmv = g;

  // People
  for (const p of people.rows) {
    const x = row(p.c, p.m, p.k);
    for (const f of ['aut', 'act', 'vac', 'vac_ft', 'vac_mt', 'retiros', 'ret_vol', 'aut_src', 'act_src', 'corte_people']) if (p[f] !== undefined) x[f] = p[f];
  }

  // Planta activa y retiros: Avatar (avatar_users) es la fuente principal; People queda como referencia
  const avMonths = new Set();
  if (raw.activos && raw.activos.length) {
    for (const r of raw.activos) avMonths.add(monthStart(r.m));
    for (const x of rows.values()) if (avMonths.has(x.m) && x.act != null) { x.act_people = x.act; x.act = null; x.act_src = null; }
    for (const r of raw.activos) Object.assign(row(r.country, monthStart(r.m), r.kitchen_id), { act: int(r.activos), act_src: 'avatar' });
    for (const x of rows.values()) if (avMonths.has(x.m) && x.act == null && (x.aut != null || x.act_people != null)) { x.act = 0; x.act_src = 'avatar'; }
  }
  if (raw.retiros && raw.retiros.length) {
    for (const x of rows.values()) if (x.retiros != null) { x.ret_people = x.retiros; delete x.retiros; delete x.ret_vol; }
    for (const r of raw.retiros) Object.assign(row(r.country, monthStart(r.m), r.kitchen_id), { retiros: int(r.retiros), ret_vol: int(r.ret_vol) });
  }

  // Autorizada de Avatar para COL/PER (sin histórico): la foto vigente desde el mes del último cambio global
  const avatarC = people.aut_avatar || ['COL', 'PER'];
  for (const r of raw.autorizada) if (kitchens[r.kitchen_id] && r.area_name) kitchens[r.kitchen_id].area = r.area_name;
  const aut = raw.autorizada.filter(r => avatarC.includes(r.country));
  const desdeGlobal = aut.length ? aut.map(r => monthStart(r.ultima_modificacion)).sort().slice(-1)[0] : null;
  const monthsAll = [...new Set([...rows.values()].map(r => r.m))].sort();
  for (const r of aut) for (const m of monthsAll) if (m >= desdeGlobal) Object.assign(row(r.country, m, r.kitchen_id), { aut: int(r.planta_autorizada), aut_src: 'avatar' });

  // días / parcial
  const cy = +corte.slice(0, 4), cm = +corte.slice(5, 7), cd = +corte.slice(8, 10);
  for (const x of rows.values()) {
    const y = +x.m.slice(0, 4), mo = +x.m.slice(5, 7), dim = daysInMonth(y, mo);
    x.dias_mes = dim;
    if (y === cy && mo === cm) { x.parcial = true; x.dias_trans = cd; } else x.dias_trans = dim;
    if (kitchens[x.k]) x.city = kitchens[x.k].city;
  }
  const corteMonth = corte.slice(0, 7) + '-01';
  // Mes siguiente (planeación): la planta sugerida usa los platos del mes en curso; activa, autorizada y
  // vacantes son las vigentes hoy (copia del mes en curso). No tiene ventas, horas ni calidad.
  const nm = new Date(Date.UTC(cy, cm, 1)), nextMonth = nm.toISOString().slice(0, 10);
  for (const x of [...rows.values()]) {
    if (x.m !== corteMonth || !kitchens[x.k] || rows.has(`${x.c}|${nextMonth}|${x.k}`)) continue;
    Object.assign(row(x.c, nextMonth, x.k), { sp: x.sp ? { act: x.sp.act } : undefined, act: x.act ?? null, act_src: x.act_src, aut: x.aut ?? null, aut_src: x.aut_src, vac: x.vac ?? null,
      futuro: true, city: x.city, dias_mes: daysInMonth(nm.getUTCFullYear(), nm.getUTCMonth() + 1), dias_trans: 0 });
  }
  const outRows = [...rows.values()].filter(x => kitchens[x.k] && x.m <= nextMonth)
    .sort((a, b) => a.c.localeCompare(b.c) || a.m.localeCompare(b.m) || a.k.localeCompare(b.k));
  const unknown = [...new Set([...rows.values()].filter(x => !kitchens[x.k]).map(x => `${x.c}|${x.k}`))].sort();

  const canal = raw.canal.map(r => ({ c: r.country, m: monthStart(r.order_month), canal: r.canal, pedidos: int(r.pedidos), platos: int(r.platos) }));

  // calidad de datos
  const quality = [];
  const q = (nivel, pais, msg) => quality.push({ nivel, pais, msg });
  const sumAut = c => aut.filter(r => r.country === c).reduce((s, r) => s + int(r.planta_autorizada), 0);
  q('alta', 'MEX', 'Planta autorizada en Avatar/Redshift congelada desde 28-abr-2026. Se usa el reporte semanal de People.');
  q('media', 'COL', 'Planta autorizada y vacantes de COL: Reporte People Colombia 2026 (cortes semanales). People agrupa 75 BOCAGRANDE dentro de Cartagena; en Avatar cada una tiene su personal, así que Cartagena puede verse con exceso y Bocagrande sin autorizada.');
  q('alta', 'PER', `Perú no tiene reporte de planta autorizada de People. Se usa Avatar (vigente, sin histórico, aplicada desde ${desdeGlobal}): ${sumAut('PER')} autorizadas.`);
  for (const c of ['MEX', 'COL', 'PER']) {
    const rs = [...rows.values()].filter(x => x.c === c && x.m === corteMonth);
    const av = rs.reduce((s, x) => s + (x.act_src === 'avatar' ? x.act || 0 : 0), 0);
    const pe = rs.reduce((s, x) => s + (x.act_people || 0), 0);
    q('baja', c, `Planta activa desde Avatar (avatar_users, contratos vigentes al cierre de cada mes; mes en curso a ${corte}): ${av} personas.` +
      (pe ? ` People reporta ${pe} en su último corte del mes (diferencia ${av - pe >= 0 ? '+' : ''}${av - pe}).` : ` People aún no reporta ${corteMonth.slice(0, 7)}.`) +
      ' Los meses pasados usan la cocina actual de cada persona: un traslado entre cocinas puede mover el histórico.');
  }
  for (const [kid, cc] of Object.entries(people.mapeo_por_confirmar || {})) q('media', kitchens[kid]?.country || '', `Mapeo por confirmar: centro de costo People "${cc}" asignado a ${kid}.`);
  for (const u of unknown) { const [c, k] = u.split('|'); q('baja', c, `Cocina sin catálogo en Redshift: ${k} (excluida).`); }
  q('media', 'TODOS', `Mes en curso parcial: ventas hasta ${corte}. Los platos se proyectan a mes completo (run-rate) para la planta sugerida.`);
  q('media', 'TODOS', 'IF de los últimos ~3 días incompleto (reviews llegan tarde).');
  q('baja', 'TODOS', `Regla de planeación: la planta sugerida de cada mes se calcula con los platos del mes anterior. ${nextMonth.slice(0, 7)} es un mes de planeación: usa los platos de ${corteMonth.slice(0, 7)} (proyectados a mes completo mientras el mes no cierre) y la planta activa y autorizada vigentes hoy.`);
  q('media', 'TODOS', `Fuera del análisis por ser punto físico, Cinnabon, acopio, CP, inactiva u otro (Maestro de KPIs, ${master.generado || 's/f'}): ${excluidas.length} ubicaciones — ${excluidas.join(', ')}.`);
  if (inferidas.length) q('media', 'TODOS', `Ubicaciones activas que no están en el Maestro de KPIs (clasificadas automáticamente): ${inferidas.join(', ')}. Agregarlas al Maestro para confirmar su tipo.`);
  if (tm.length) {
    const tot = tm.reduce((a, r) => a + r.ordenes, 0), ok = tm.reduce((a, r) => a + r.ordenes_ok, 0);
    const sinStd = [...pond.values()].reduce((a, x) => a + x.fb, 0), all = [...pond.values()].reduce((a, x) => a + x.pond, 0);
    q('baja', 'TODOS', `Tiempos estándar por marca (${tm[0].desde} a ${tm[0].hasta}, sin incluir): ${ok.toLocaleString('es-CO')} de ${tot.toLocaleString('es-CO')} órdenes con registro confiable (${(100 * (1 - ok / tot)).toFixed(1)} % excluidas por tiempos atípicos o sin marcar). Marcas con menos de ${minOrd} órdenes válidas usan el promedio del país.`);
  } else q('media', 'TODOS', 'Sin tiempos de cocción y empaque por marca: los platos no se ponderan por complejidad.');
  q('baja', 'TODOS', 'Platos = unidades principales de pedidos Finalized (el Excel original incluía cancelados: +0,5–0,8 %).');

  return {
    meta: Object.assign({
      generado: new Date().toISOString().slice(0, 16), corte_ventas: corte, people_generado: people.generado,
      fuentes: {
        ventas: 'Redshift fdgy_views.orders_consolidado + order_items', if_: 'Redshift fdgy_views.ontime_infull_order', horas: 'Redshift fdgy_views.shifts',
        tiempos: 'Redshift fdgy_views.orders_consolidado (minutes_cooking_to_packing, minutes_packing_to_waiting_for_delivery)',
        planta_activa: 'Redshift fdgy_views.avatar_users (Avatar) – contratos vigentes al cierre de cada mes, áreas cocina / punto físico / CP',
        retiros: 'Redshift fdgy_views.avatar_users – fecha y tipo de retiro',
        autorizada_mex_col: 'People – Reportes People México y Colombia 2026 (Data Vacantes, cortes semanales)',
        autorizada_per: 'Redshift fdgy_views.authorized_staff (Avatar, vigente)',
      },
      people_mex_resumen: people.mex_resumen, people_col_resumen: people.col_resumen,
    }, meta),
    models, splits, horarios, recargos, kitchens: Object.values(kitchens), rows: outRows, canal, marca, marca_k, quality,
    tiempos: { pais: tPais, marcas: tm, min_ordenes_marca: minOrd, desde: tm[0]?.desde || null, hasta: tm[0]?.hasta || null },
  };
}

module.exports = { buildData };
