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
    if ((master.excluir || []).includes(k.tipo)) { excluidas.push(`${k.id} (${k.tipo})`); delete kitchens[k.id]; }
    else if (k.tipo_src === 'inferido' && k.status === 'ACTIVE') inferidas.push(`${k.id} → ${k.tipo}`);
  }
  const rows = new Map();
  const row = (c, m, k) => { const key = `${c}|${m}|${k}`; if (!rows.has(key)) rows.set(key, { c, m, k }); return rows.get(key); };

  for (const r of raw.volumen) Object.assign(row(r.country, monthStart(r.order_month), r.kitchen_id), { platos: int(r.platos), pedidos: int(r.pedidos), dias: int(r.dias) });
  for (const r of raw.if) Object.assign(row(r.country, monthStart(r.m), r.kitchen_id), { if_ord: int(r.ordenes), if_quejas: int(r.quejas), ot_base: int(r.ot_base), ot_tarde: int(r.ot_tarde) });
  for (const r of raw.turnos) {
    if (!kitchens[r.kitchen_id]) continue;
    Object.assign(row(r.country, monthStart(r.m), r.kitchen_id), { turnos: int(r.turnos), horas: int(r.horas), extras: int(r.extras), extras_falta: int(r.extras_falta) });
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
  const outRows = [...rows.values()].filter(x => kitchens[x.k] && x.m <= corteMonth)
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
  q('media', 'TODOS', `Fuera del análisis por ser punto físico, Cinnabon u otro (Maestro de KPIs, ${master.generado || 's/f'}): ${excluidas.length} ubicaciones — ${excluidas.join(', ')}.`);
  if (inferidas.length) q('media', 'TODOS', `Ubicaciones activas que no están en el Maestro de KPIs (clasificadas automáticamente): ${inferidas.join(', ')}. Agregarlas al Maestro para confirmar su tipo.`);
  q('baja', 'TODOS', 'Platos = unidades principales de pedidos Finalized (el Excel original incluía cancelados: +0,5–0,8 %).');

  return {
    meta: Object.assign({
      generado: new Date().toISOString().slice(0, 16), corte_ventas: corte, people_generado: people.generado,
      fuentes: {
        ventas: 'Redshift fdgy_views.orders_consolidado + order_items', if_: 'Redshift fdgy_views.ontime_infull_order', horas: 'Redshift fdgy_views.shifts',
        planta_activa: 'Redshift fdgy_views.avatar_users (Avatar) – contratos vigentes al cierre de cada mes, áreas cocina / punto físico / CP',
        retiros: 'Redshift fdgy_views.avatar_users – fecha y tipo de retiro',
        autorizada_mex_col: 'People – Reportes People México y Colombia 2026 (Data Vacantes, cortes semanales)',
        autorizada_per: 'Redshift fdgy_views.authorized_staff (Avatar, vigente)',
      },
      people_mex_resumen: people.mex_resumen, people_col_resumen: people.col_resumen,
    }, meta),
    models, kitchens: Object.values(kitchens), rows: outRows, canal, marca, marca_k, quality,
  };
}

module.exports = { buildData };
