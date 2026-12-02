/* Planta Operativa · Foodology — aplicativo estático (datos en data.json) */
'use strict';

const COUNTRIES = { MEX: 'México', COL: 'Colombia', PER: 'Perú' };
const C = { aut: '#1A5FA8', act: '#0F9ED5', req: '#C76A1A', vol: '#7A5BB5',
  def: '#C0392B', ok: '#2E8B57', exc: '#B7860B', pend: '#9AA3AE', grid: '#EEF1F5', ink2: '#5B6676' };
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

let D = null;                 // data.json
let K = {};                   // kitchens by id
const S = {                   // estado de la UI
  view: 'resumen', country: 'COL', month: null, city: '', kitchen: null,
  rc: 'COL',                    // país seleccionado en el resumen ejecutivo (pestañas; sin vista global)
  aCity: '',                    // ciudad seleccionada en Análisis operativo
  planTab: 'planta', cfgTab: 'metodologia',
  params: { tolerancia: 0, modelo: {}, costoMes: {}, sinCP: true, umbral: { brecha: 0.05, cobOk: 0.97, cobWarn: 0.90 } },
  sim: { growth: 8, scenario: 'base', months: 1, perK: {}, model: null, actOverride: {}, hire: { modo: 'ciudad', pais: null, ciudad: {}, manual: {} } },
};
const charts = [];

// ------------------------------------------------------------------ utils
const $ = (s, el = document) => el.querySelector(s);
const fmt = (v, d = 0) => (v == null || isNaN(v)) ? '—' : (Number(v) + 0).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/^-(0(,0+)?)$/, '$1');
const pct = (v, d = 1) => (v == null || !isFinite(v)) ? '—' : (v * 100).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %';
const sgn = (v, d = 0) => (v == null || isNaN(v)) ? '—' : (v > 0 ? '+' : '') + fmt(v, d);
const mlabel = m => m ? `${MES[+m.slice(5, 7) - 1]}-${m.slice(2, 4)}` : '';
const roundHalfUp = x => Math.floor(x + 0.5);
const sum = (a, f) => a.reduce((s, x) => s + (f(x) ?? 0), 0);
const sumN = (a, f) => { const v = a.map(f).filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) : null; };
const prevMonth = m => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1; if (mo === 0) { y--; mo = 12; } return `${y}-${String(mo).padStart(2, '0')}-01`; };
const addMonths = (m, n) => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n; y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12; return `${y}-${String(mo + 1).padStart(2, '0')}-01`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function destroyCharts() { while (charts.length) charts.pop().destroy(); }
function mkChart(el, cfg) {
  const userPlugins = (cfg.options || {}).plugins || {};
  cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false }, scales: {} }, cfg.options || {});
  cfg.options.plugins = Object.assign({ legend: { display: false } }, userPlugins,
    { tooltip: Object.assign({ backgroundColor: '#1B2433', titleFont: { family: 'Poppins' }, bodyFont: { family: 'Poppins' } }, userPlugins.tooltip || {}) });
  const sc = cfg.options.scales;
  for (const ax of Object.keys(sc)) {
    sc[ax].grid = Object.assign({ color: C.grid, drawTicks: false }, sc[ax].grid || {});
    sc[ax].border = { display: false };
    sc[ax].ticks = Object.assign({ color: C.ink2, font: { family: 'Poppins', size: 10.5 }, padding: 6 }, sc[ax].ticks || {});
  }
  const ch = new Chart(el, cfg); charts.push(ch); return ch;
}
function legend(items) {
  return `<div class="legend">${items.map(([c, t, dash]) => `<span><i class="${dash ? 'dash' : ''}" style="background:${c};color:${c}"></i>${t}</span>`).join('')}</div>`;
}
function downloadCSV(name, rows, cols) {
  const head = cols.map(c => c[1]).join(';');
  const body = rows.map(r => cols.map(c => { const v = typeof c[0] === 'function' ? c[0](r) : r[c[0]]; return v == null ? '' : String(v).replace(/;/g, ','); }).join(';')).join('\n');
  const blob = new Blob(['﻿' + head + '\n' + body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}

// ------------------------------------------------------------------ motor de cálculo
function modelFor(country) {
  const id = S.params.modelo[country] || D.models.country_defaults[country].model;
  return D.models.models.find(m => m.id === id);
}
// ---- Modelo 3: horas productivas ------------------------------------------------
const M3 = () => D.models.models.find(m => m.type === 'horas');
const P3 = () => M3().params;
/** Horas no productivas por turno: alimentación + margen no productivo diario. */
const noProdTurno = () => P3().alimentacion_h_turno + P3().no_productivo_min_dia / 60;
function jornadaSemanal(country, month) {
  const sched = P3().jornada_semanal[country] || [{ desde: '2000-01-01', h: 48 }];
  let h = sched[0].h; for (const s of sched) if (month >= s.desde) h = s.h; return h;
}
/** Horas productivas por persona al mes = (jornada − días × margen no productivo) × semanas/mes. */
function horasProdPersona(country, month) {
  const p = P3(), sem = 52 / 12;
  return (jornadaSemanal(country, month) - p.dias_semana * p.no_productivo_min_dia / 60) * sem;
}
/** Peso del tiempo por marca (0 = platos simples, 1 = platos ponderados por complejidad). */
const PESO = () => ((P3().tiempos?.peso_pct ?? 100) / 100);
/** Factor de complejidad del mix de marcas de una cocina-mes: platos ponderados ÷ platos (1 si no hay tiempos). */
const mixFactor = r => (r.platos_pond != null && r.platos) ? r.platos_pond / r.platos : 1;
/** Multiplicador que se aplica a los platos para el modelo de horas, según el peso configurado. */
const mixMult = r => 1 - PESO() + PESO() * mixFactor(r);
const horasProdReales = r => (r.horas != null && r.turnos) ? r.horas - r.turnos * noProdTurno() : null;
/** Calibra por país: horas_productivas = a + b × platos, con OLS sobre cocina-mes de buen desempeño. */
/** Carga fija (horas/mes) de una cocina según su horario de operación: horas abiertas/semana × días del mes ÷ 7 × personas mínimas en piso. */
const diasDelMes = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
function aHorario(kid, month, equipo) {
  const h = D.horarios?.[kid]; if (!h || !month) return null;
  const hs = equipo ? h.equipos[equipo] : h.horas_sem; if (hs == null) return null;
  return hs * diasDelMes(month) / 7 * (P3().carga_fija?.personas_min_piso ?? 1);
}
function calibrate() {
  const p = P3(), out = {};
  const ols = (pts) => { const n = pts.length, mx = pts.reduce((s, o) => s + o.x, 0) / n, my = pts.reduce((s, o) => s + o.y, 0) / n;
    let sxy = 0, sxx = 0, syy = 0; for (const o of pts) { sxy += (o.x - mx) * (o.y - my); sxx += (o.x - mx) ** 2; syy += (o.y - my) ** 2; }
    return { b: sxy / sxx, a: my - sxy / sxx * mx, r2: sxy * sxy / (sxx * syy) }; };
  for (const c of Object.keys(COUNTRIES)) {
    const ms = [...new Set(D.rows.filter(r => r.c === c && !r.parcial && r.turnos).map(r => r.m))].sort().slice(-p.calib_meses);
    const base = D.rows.filter(r => r.c === c && ms.includes(r.m) && !r.parcial && K[r.k]?.tipo === 'Cocina'
      && r.platos >= p.platos_min_calib && r.turnos && r.if_ord)
      .map(r => ({ k: r.k, m: r.m, x: r.platos * mixMult(r), x0: r.platos, x1: r.platos_pond ?? r.platos, y: horasProdReales(r), ifv: 1 - r.if_quejas / r.if_ord, ef: (r.extras_falta || 0) / r.horas }))
      .filter(o => o.y > 0);
    const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
    const mIf = med(base.map(o => o.ifv)), mEf = med(base.map(o => o.ef));
    let sample = base.filter(o => o.ifv >= mIf && o.ef <= mEf), criterio = 'benchmark';
    if (sample.length < 15) { sample = base; criterio = 'todas (benchmark con pocos datos)'; }
    const n = sample.length;
    if (n < 5) { out[c] = null; continue; }
    // País con horario de operación en todas sus cocinas de la muestra: carga fija por horario y pendiente robusta
    if (sample.every(o => D.horarios?.[o.k])) {
      const pts = sample.map(o => ({ ...o, a: aHorario(o.k, o.m) })), ratios = pts.map(o => (o.y - o.a) / o.x).sort((x, y) => x - y);
      const bMed = ratios.length % 2 ? ratios[(ratios.length - 1) / 2] : (ratios[ratios.length / 2 - 1] + ratios[ratios.length / 2]) / 2;
      const bLS = pts.reduce((s, o) => s + o.x * (o.y - o.a), 0) / pts.reduce((s, o) => s + o.x * o.x, 0);
      const my2 = pts.reduce((s, o) => s + o.y, 0) / n, sse = pts.reduce((s, o) => s + (o.y - o.a - bMed * o.x) ** 2, 0), sst = pts.reduce((s, o) => s + (o.y - my2) ** 2, 0);
      const fit = (key) => { const q = pts.map(o => ({ ...o, xx: key === 'x0' ? o.x0 : o.x1 })).map(o => (o.y - o.a) / o.xx).sort((x, y) => x - y); const bm = q.length % 2 ? q[(q.length - 1) / 2] : (q[q.length / 2 - 1] + q[q.length / 2]) / 2;
        const e = pts.reduce((s, o) => s + (o.y - o.a - bm * (key === 'x0' ? o.x0 : o.x1)) ** 2, 0); return 1 - e / sst; };
      out[c] = { modo: 'horario', a: pts.reduce((s, o) => s + o.a, 0) / n, b: bMed, bLS, n, nTotal: base.length, r2: 1 - sse / sst, r2Simple: fit('x0'), r2Pond: fit('x1'), meses: ms, criterio, mIf, mEf,
        pph: pts.reduce((s, o) => s + o.x, 0) / pts.reduce((s, o) => s + o.y, 0) };
      continue;
    }
    const mx = sample.reduce((s, o) => s + o.x, 0) / n, my = sample.reduce((s, o) => s + o.y, 0) / n;
    let sxy = 0, sxx = 0, syy = 0; for (const o of sample) { sxy += (o.x - mx) * (o.y - my); sxx += (o.x - mx) ** 2; syy += (o.y - my) ** 2; }
    const b = sxy / sxx, a = my - b * mx;
    const f0 = ols(sample.map(o => ({ x: o.x0, y: o.y }))), f1 = ols(sample.map(o => ({ x: o.x1, y: o.y })));
    out[c] = { a, b, n, nTotal: base.length, r2: sxy * sxy / (sxx * syy), r2Simple: f0.r2, r2Pond: f1.r2, meses: ms, criterio, mIf, mEf,
      pph: sample.reduce((s, o) => s + o.x, 0) / sample.reduce((s, o) => s + o.y, 0) };
  }
  D.calib = out;
}
function horasReq(platosMes, country, kid, month, equipo) {
  const cal = D.calib?.[country]; if (platosMes == null || !cal) return null;
  const a = cal.modo === 'horario' ? (aHorario(kid, month, equipo) ?? cal.a) : cal.a;
  return Math.max(0, a + cal.b * platosMes);
}
function requerido(platosMes, model, country, month, kid) {
  if (platosMes == null || !model) return null;
  if (model.type === 'horas') {
    const hr = horasReq(platosMes, country, kid, month); if (hr == null) return null;
    const p = model.params;
    return Math.max(p.min_personas, roundHalfUp(hr * (1 + p.buffer_pct / 100) / horasProdPersona(country, month)));
  }
  return roundHalfUp(model.slope * platosMes + model.intercept);
}
/** Platos del mes de una fila; si el mes está en curso, proyectados a mes completo (run-rate). */
const platosMes = r => r.platos == null ? null : (r.parcial ? r.platos / r.dias_trans * r.dias_mes : r.platos);
let IDX = new Map();   // kitchen|mes -> fila cruda
const isFuture = (c, m) => D.rows.some(r => (c === 'ALL' || r.c === c) && r.m === m && r.futuro);
/** Umbral de platos por persona de cada ciudad = X % de la mediana de las cocinas de esa ciudad (con menos de N cocinas se usa la mediana del país).
 *  Por debajo del umbral la cocina hace pocos platos por persona: antes de contratar conviene revisar tiempos y eficiencia. */
const umbralPct = () => (S.params.umbralPct ?? P3().umbral_prod_pct ?? 85) / 100;
function umbralesCiudad(list, pct = umbralPct()) {
  const med = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
  const out = new Map(), all = med(list.map(x => x.prod)), minK = P3().umbral_min_cocinas_ciudad ?? 3, by = {};
  out.set('_pais', all == null ? null : all * pct);
  list.forEach(x => (by[x.city] = by[x.city] || []).push(x.prod));
  for (const c in by) out.set(c, by[c].length >= minK ? med(by[c]) * pct : out.get('_pais'));
  return out;
}
const _umbMes = new Map();
/** Umbrales del mes M: platos del mes base (proyectados a mes completo) ÷ planta activa de cada cocina. */
function umbralesMes(country, m) {
  const key = `${country}|${m}|${umbralPct()}|${D.meta?.generado}`; if (_umbMes.has(key)) return _umbMes.get(key);
  const list = [];
  for (const r of D.rows) {
    if (r.c !== country || r.m !== m) continue;
    const k = K[r.k]; if (!k || k.tipo === 'CP' || k.type === 'PRODUCTION_CENTER' || !(r.act > 0)) continue;
    const base = IDX.get(r.k + '|' + prevMonth(m)), pl = base ? platosMes(base) : null;
    if (pl == null || pl < (P3().platos_min_operacion ?? 0)) continue;
    list.push({ city: k.city, prod: pl / r.act });
  }
  const o = umbralesCiudad(list); _umbMes.set(key, o); return o;
}
/** Costo mensual de una persona más (país con costos cargados: hoy COL): salario + auxilio + recargos nocturno y dominical/festivo (según las horas
 *  que la cocina trabaja de noche y en domingo/festivo) + cargas de ley sobre todo eso. El salario real se puede escribir en Metodología. */
const fmtCOP = v => v == null ? '<span class="na">—</span>' : '$ ' + Math.round(v).toLocaleString('es-CO');
function costoPersona(country, kid, month) {
  const c = D.models?.costos?.[country]; if (!c) return null;
  const ov = S.params.costoMes?.[country], sal = ov > 0 ? ov : c.salario_base, aux = sal <= 2 * c.smmlv ? (c.auxilio_transporte || 0) : 0;
  const m = month || S.month || '2026-12-01';
  const pctDom = [...c.recargo_dominical_festivo].sort((a, b) => a.desde.localeCompare(b.desde)).filter(x => x.desde <= m).pop()?.pct ?? c.recargo_dominical_festivo[0].pct;
  const R0 = kid ? D.recargos?.[kid] : null, R = (R0 && R0.turnos >= c.min_turnos_cocina) ? R0 : D.recargos?._pais || { noche: 0, dom: 0 };
  // las horas ordinarias de un mes (210 h con jornada de 42 h/sem) × valor de la hora = salario; el recargo es la fracción de esas horas × porcentaje
  const rNoc = sal * R.noche * c.recargo_nocturno, rDom = sal * R.dom * pctDom, recargos = rNoc + rDom;
  const det = c.componentes.map(k => ({ label: k.label, pct: k.pct, v: (k.base === 'salario' ? sal + (k.id === 'vacaciones' ? 0 : recargos) : sal + aux + recargos) * k.pct / 100 }));
  const cargas = det.reduce((p, q) => p + q.v, 0), total = sal + aux + recargos + cargas;
  return { moneda: c.moneda, sal, aux, rNoc, rDom, recargos, det, cargas, total, override: ov > 0, fuente: c.fuente, shareNoche: R.noche, shareDom: R.dom, pctDom, propia: R === R0 };
}
/** Cajeros fijos de un punto físico (rol distinto a cocina), se suman a la sugerida del modelo. */
const cajerosDe = kid => K[kid]?.tipo === 'Punto Físico' ? (P3().cajeros_punto_fisico ?? 2) : 0;
/** Sugerida pura del modelo (sin regla de estabilidad) para una fila cocina-mes. */
function reqModeloDe(r, model) {
  const k = K[r.k] || {};
  if (k.tipo === 'CP' || k.type === 'PRODUCTION_CENTER') return null;
  const b = IDX.get(r.k + '|' + prevMonth(r.m)); if (!b) return null;
  const pb = platosMes(b);
  if (k.status !== 'ACTIVE' || (pb ?? 0) < (P3().platos_min_operacion ?? 0)) return null;
  const mdl = model || modelFor(r.c);
  return requerido(mdl.type === 'horas' ? pb * mixMult(b) : pb, mdl, r.c, r.m, r.k) + cajerosDe(r.k);
}
/** Enriquecer una fila (cocina-mes) con métricas calculadas. */
function calc(r, model) {
  const k = K[r.k] || {};
  const o = Object.assign({}, r);
  o.name = k.name; o.type = k.type; o.city = k.city;
  o.isCP = k.tipo === 'CP' || k.type === 'PRODUCTION_CENTER';
  o.isPF = k.tipo === 'Punto Físico';   // incluidos: sugerida = modelo de cocina + cajeros
  o.cajeros = cajerosDe(r.k);
  o.platosEq = platosMes(r);
  // Regla de planeación: la planta de un mes se calcula con los platos del MES ANTERIOR
  // (oct explica nov, nov explica dic). Si el mes base está en curso, se usa su proyección a mes completo.
  const base = IDX.get(r.k + '|' + prevMonth(r.m));
  o.mesBase = prevMonth(r.m);
  o.platosBase = base ? platosMes(base) : null;
  o.baseParcial = !!base?.parcial;
  // Sin sugerida: CP, cocinas inactivas o sin operación real en el mes base (menos de N platos)
  o.sinOperacion = !o.isCP && (k.status !== 'ACTIVE' || (o.platosBase ?? 0) < (P3().platos_min_operacion ?? 0));
  const mdl = model || modelFor(r.c);
  o.factorMix = base && base.platos_pond != null && base.platos ? base.platos_pond / base.platos : null;
  // platos que usa el modelo de horas: mes base, proyectado a mes completo y ponderado por el tiempo estándar de cada marca
  o.platosModelo = o.platosBase == null ? null : o.platosBase * mixMult(base);
  o.reqModelo = (o.isCP || o.sinOperacion) ? null : requerido(mdl.type === 'horas' ? o.platosModelo : o.platosBase, mdl, r.c, r.m, r.k) + o.cajeros;
  // Regla de estabilidad: la sugerida no baja respecto a lo sugerido en los últimos N meses (máx. de la ventana)
  o.req = o.reqModelo;
  const vent = P3().ventana_sin_bajar_meses ?? 0;
  if (o.reqModelo != null && vent > 1) {
    for (let i = 1; i < vent; i++) {
      const prev = IDX.get(r.k + '|' + addMonths(r.m, -i)); if (!prev) continue;
      const v = reqModeloDe(prev, mdl); if (v != null && v > o.req) { o.req = v; o.reqPisoMes = addMonths(r.m, -i); }
    }
  }
  o.hpReal = horasProdReales(r);
  o.hpReq = (o.isCP || o.sinOperacion) ? null : horasReq(o.platosModelo, r.c, r.k, r.m);
  // horas que pide el modelo para el volumen del PROPIO mes (diagnóstico de eficiencia, no planta)
  o.hpNec = (o.isCP || o.platosEq == null) ? null : horasReq(o.platosEq * mixMult(r), r.c, r.k, r.m);
  o.pph = (o.hpReal && r.platos) ? r.platos / o.hpReal : null;
  o.hpPersona = horasProdPersona(r.c, r.m);
  o.act = r.act ?? null; o.aut = r.aut ?? null;
  o.gapAct = (o.act != null && o.req != null) ? o.act - o.req : null;
  o.gapAut = (o.aut != null && o.req != null) ? o.aut - o.req : null;
  o.gapActAut = (o.act != null && o.aut != null) ? o.act - o.aut : null;
  // Costo de cubrir el déficit: personas que faltan frente a la sugerida × costo mensual por persona (solo países con costos cargados)
  const cp = costoPersona(r.c, r.k, r.m);
  o.porContratar = (o.gapAct != null) ? Math.max(0, -o.gapAct) : null;
  o.sinAutorizar = (o.porContratar != null && o.aut != null && o.act != null) ? Math.max(0, o.porContratar - Math.max(0, o.aut - o.act)) : null;
  o.costoMes = (cp && o.porContratar != null) ? o.porContratar * cp.total : null;
  o.costoPorPersona = cp ? cp.total : null;
  // Umbral de platos por persona de la ciudad: por debajo, antes de contratar se revisa eficiencia
  o.prodBase = (o.platosBase != null && o.act > 0) ? o.platosBase / o.act : null;
  const um = o.isCP ? null : umbralesMes(r.c, r.m); o.umbral = um ? (um.get(o.city) ?? um.get('_pais')) : null;
  o.bajoUmbral = o.prodBase != null && o.umbral != null && o.prodBase < o.umbral;
  o.prioridad = o.porContratar > 0 ? (o.bajoUmbral ? 'Eficiencia primero' : 'Contratar') : null;
  o.cob = (o.act != null && o.aut) ? o.act / o.aut : null;
  o.util = (o.req != null && o.act) ? o.req / o.act : null;
  o.prodMes = (o.platosEq != null && o.act) ? o.platosEq / o.act : null;
  o.prodDia = (r.platos != null && r.dias && o.act) ? r.platos / r.dias / o.act : null;
  o.ifv = r.if_ord ? 1 - r.if_quejas / r.if_ord : null;
  // On Time (WTS): solo plataformas con dato de espera del domiciliario; sin dato si cubre < 30 % de las órdenes
  o.ot = (r.ot_base && r.if_ord && r.ot_base >= 0.3 * r.if_ord) ? 1 - r.ot_tarde / r.ot_base : null;
  o.gapPct = (o.gapAct != null && o.req) ? o.gapAct / o.req : null;
  o.heFaltaPct = (r.extras_falta != null && r.horas) ? r.extras_falta / r.horas : null;
  const tol = S.params.tolerancia;
  o.estado = (o.gapAct == null) ? 'pendiente' : (o.gapAct < -tol ? 'deficit' : (o.gapAct > tol ? 'exceso' : 'adecuada'));
  return o;
}
function rowsFor(country, month, city) {
  return D.rows.filter(r => (country === 'ALL' || r.c === country) && r.m === month && inCity(r.city, city))
    .map(r => calc(r)).filter(r => !(S.params.sinCP && r.isCP && r.platos == null && r.act == null && r.aut == null));
}
function kitchenRows(o) { return o.filter(r => !r.isCP); }
function aggregate(rows) {
  const kit = kitchenRows(rows);
  const withAll = kit.filter(r => r.act != null && r.req != null);
  const a = {
    aut: sumN(rows, r => r.aut), act: sumN(rows, r => r.act),
    req: sumN(kit, r => r.req), platos: sumN(kit, r => r.platos), platosEq: sumN(kit, r => r.platosEq),
    pedidos: sumN(kit, r => r.pedidos), vac: sumN(rows, r => r.vac), retiros: sumN(rows, r => r.retiros), retVol: sumN(rows, r => r.ret_vol),
    actPeople: sumN(rows, r => r.act_people),
    cocinas: kit.filter(r => r.platos || (r.futuro && r.platosBase)).length,
    ifOrd: sum(kit, r => r.if_ord), ifQ: sum(kit, r => r.if_quejas),
    extras: sumN(rows, r => r.extras), extrasFalta: sumN(rows, r => r.extras_falta), horas: sumN(rows, r => r.horas),
    nDef: withAll.filter(r => r.estado === 'deficit').length, nOk: withAll.filter(r => r.estado === 'adecuada').length,
    nExc: withAll.filter(r => r.estado === 'exceso').length, nPend: kit.filter(r => r.estado === 'pendiente' && r.platos).length,
    nEval: withAll.length,
  };
  // brechas solo sobre cocinas con ambos datos (no mezclar faltantes con cero)
  a.porContratar = sumN(kit, r => r.porContratar); a.sinAutorizar = sumN(kit, r => r.sinAutorizar); a.costoMes = kit.some(r => r.costoMes != null) ? sumN(kit, r => r.costoMes) : null;
  a.actK = sumN(withAll, r => r.act); a.reqK = sumN(withAll, r => r.req);
  a.gapAct = withAll.length ? a.actK - a.reqK : null;
  const withAut = kit.filter(r => r.aut != null && r.req != null);
  a.gapAut = withAut.length ? sumN(withAut, r => r.aut) - sumN(withAut, r => r.req) : null;
  // Base comparable con la sugerida: solo cocinas que tienen planta sugerida (con ventas en el mes)
  const base = kit.filter(r => r.req != null);
  a.autBase = sumN(base, r => r.aut); a.actBase = sumN(base, r => r.act);
  const cps = rows.filter(r => r.isCP);
  a.autCP = sumN(cps, r => r.aut); a.actCP = sumN(cps, r => r.act);
  const otros = kit.filter(r => r.req == null && (r.aut || r.act));
  a.autOtros = sumN(otros, r => r.aut); a.actOtros = sumN(otros, r => r.act);
  a.otrosTxt = otros.map(r => `${r.k} (${r.aut ?? 0} aut / ${r.act ?? 0} act)`).join(', ');
  a.cobTot = (a.act != null && a.aut) ? a.act / a.aut : null;   // incluye CP y cocinas sin operación
  const kp = kit.filter(r => r.act && r.platosEq);
  a.prod = kp.length ? sum(kp, r => r.platosEq) / sum(kp, r => r.act) : null;              // ratio de totales
  a.prodAvg = kp.length ? sum(kp, r => r.prodMes) / kp.length : null;                       // promedio de ratios
  const kd = kit.filter(r => r.prodDia != null);
  a.prodDia = kd.length ? sum(kd, r => r.platos) / sum(kd, r => r.dias * r.act) : null;
  a.ifv = a.ifOrd ? 1 - a.ifQ / a.ifOrd : null;
  a.cob = a.autBase ? (a.actBase ?? 0) / a.autBase : null;   // misma base que la sugerida: cocinas con sugerida
  a.avgPlatos = a.cocinas ? a.platosEq / a.cocinas : null;
  a.platosBase = sumN(kit, r => r.platosBase);
  a.futuro = kit.length > 0 && kit.every(r => r.futuro);
  if (a.futuro) a.platosEq = a.platosBase;   // mes de planeación: el volumen de referencia es el del mes base
  // brecha bruta: la neta compensa déficits con excesos de otras cocinas
  a.defBruto = withAll.length ? sum(withAll, r => Math.min(0, r.gapAct)) : null;
  a.excBruto = withAll.length ? sum(withAll, r => Math.max(0, r.gapAct)) : null;
  a.gapPct = a.reqK ? a.gapAct / a.reqK : null;
  a.nAutInsuf = kit.filter(r => r.gapAut != null && r.gapAut < 0).length;
  const ko = kit.filter(r => r.ot != null);
  a.otBase = sum(ko, r => r.ot_base); a.ot = a.otBase ? 1 - sum(ko, r => r.ot_tarde) / a.otBase : null;
  const kh = kit.filter(r => r.horas);
  a.heFaltaPct = kh.length ? sum(kh, r => r.extras_falta || 0) / sum(kh, r => r.horas) : null;
  return a;
}
function months(country) { return [...new Set(D.rows.filter(r => !country || country === 'ALL' || r.c === country).map(r => r.m))].sort(); }
function defaultMonth(country) {
  if (country === 'ALL') return Object.keys(COUNTRIES).map(c => defaultMonth(c)).sort()[0];
  const ms = months(country).filter(m => D.rows.some(r => r.c === country && r.m === m && r.act != null && !r.futuro));
  return ms.length ? ms[ms.length - 1] : months(country).slice(-1)[0];
}
/** Filtro de ciudad múltiple: S.city = '' (todas) o ciudades unidas por '|'. */
const inCity = (city, sel) => !sel || sel.split('|').includes(city);
function cities(country) { return [...new Set(D.kitchens.filter(k => country === 'ALL' || k.country === country).map(k => k.city))].sort(); }
const isPartial = (country, m) => D.rows.some(r => (country === 'ALL' || r.c === country) && r.m === m && r.parcial);

// ------------------------------------------------------------------ filtros
const FLAGS = { COL: '🇨🇴', MEX: '🇲🇽', PER: '🇵🇪', ALL: '🌐' };
const SW_NAMES = { COL: 'Colombia', MEX: 'México', PER: 'Perú', ALL: 'Global' };
function renderFilters(opts) {
  const f = $('#filters'); let h = '';
  const CC = opts.cc || S.country;
  if (opts.rc) h += `<div class="f"><label>País</label><select id="fRc">${[['ALL', 'Todos · Foodology'], ...Object.entries(COUNTRIES)].map(([k, v]) => `<option value="${k}" ${S.rc === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
  if (opts.country) h += `<div class="f"><label>País</label><select id="fCountry">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${S.country === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
  if (opts.month) {
    if (!months(CC).includes(S.month)) S.month = defaultMonth(CC);
    const ms = months(CC).slice().reverse();
    h += `<div class="f"><label>Mes</label><select id="fMonth">${ms.map(m => `<option value="${m}" ${S.month === m ? 'selected' : ''}>${mlabel(m)}${isPartial(CC, m) ? ' (parcial)' : isFuture(CC, m) ? ' (planeación)' : ''}</option>`).join('')}</select></div>`;
  }
  if (opts.city) { const sel = S.city ? S.city.split('|') : [], cs = cities(CC);
    h += `<div class="f"><label>Ciudad</label><details class="msel" id="fCity"><summary>${sel.length === 0 ? 'Todas' : sel.length <= 2 ? esc(sel.join(', ')) : sel.length + ' ciudades'}</summary><div class="msel-box"><a class="msel-all">Todas</a>${cs.map(c => `<label><input type="checkbox" value="${esc(c)}" ${sel.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div></details></div>`; }
  if (opts.kitchen) {
    const ks = D.kitchens.filter(k => k.country === S.country && inCity(k.city, S.city) && D.rows.some(r => r.k === k.id)).sort((a, b) => a.id.localeCompare(b.id));
    if (!ks.find(k => k.id === S.kitchen)) S.kitchen = ks[0]?.id;
    h += `<div class="f"><label>Cocina</label><select id="fKitchen">${ks.map(k => `<option value="${esc(k.id)}" ${S.kitchen === k.id ? 'selected' : ''}>${esc(k.id)}</option>`).join('')}</select></div>`;
  }
  f.innerHTML = h;
  $('#fCountry')?.addEventListener('change', e => { S.country = e.target.value; S.city = ''; S.month = defaultMonth(S.country); S.kitchen = null; render(); });
  $('#fRc')?.addEventListener('change', e => { S.rc = e.target.value; S.city = ''; if (S.rc !== 'ALL') S.country = S.rc; if (!months(S.rc).includes(S.month)) S.month = defaultMonth(S.rc); render(); });
  $('#fMonth')?.addEventListener('change', e => { S.month = e.target.value; render(); });
  const fc = $('#fCity');
  if (fc) {
    fc.querySelectorAll('input').forEach(i => i.onchange = () => { S.city = [...fc.querySelectorAll('input:checked')].map(x => x.value).join('|'); S.kitchen = null; S._cityOpen = true; render(); });
    fc.querySelector('.msel-all').onclick = () => { S.city = ''; S.kitchen = null; S._cityOpen = true; render(); };
    if (S._cityOpen) { fc.open = true; S._cityOpen = false; }
  }
  $('#fKitchen')?.addEventListener('change', e => { S.kitchen = e.target.value; render(); });
}

// ------------------------------------------------------------------ componentes
function kpi(label, value, detail = '', color = null) {
  return `<div class="kpi ${color ? 'bar' : ''}" style="${color ? `--c:${color}` : ''}"><div class="l">${label}</div><div class="v">${value}</div><div class="d">${detail}</div></div>`;
}
/** Detalle de cómo se llega del total del país a la base de cocinas comparable con la sugerida. */
function baseDet(a, f) {
  const tot = a[f], cp = a[f + 'CP'], ot = a[f + 'Otros'];
  const parts = [];
  if (cp) parts.push(`CP ${fmt(cp)}`);
  if (ot) parts.push(`<span title="${esc(a.otrosTxt)}">sin ventas/apertura ${fmt(ot)}</span>`);
  return `Total ${fmt(tot)}${parts.length ? ' = cocinas + ' + parts.join(' + ') : ''}`;
}
const chip = e => `<span class="chip st-${e}">${{ deficit: 'Déficit', adecuada: 'Adecuada', exceso: 'Exceso', pendiente: 'Pendiente' }[e]}</span>`;
function deltaTxt(cur, prev, isPct = false) {
  if (cur == null || prev == null || prev === 0) return '';
  const d = (cur - prev) / Math.abs(prev);
  return `<span class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '▲' : '▼'} ${pct(Math.abs(d))}</span> vs mes ant.`;
}
function statusStack(a) {
  const tot = a.nDef + a.nOk + a.nExc + a.nPend; if (!tot) return '<div class="muted">Sin datos de planta para el periodo.</div>';
  const seg = (n, c, t) => n ? `<div title="${t}: ${n}" style="width:${n / tot * 100}%;background:${c}"></div>` : '';
  return `<div class="stack">${seg(a.nDef, C.def, 'Déficit')}${seg(a.nOk, C.ok, 'Adecuada')}${seg(a.nExc, C.exc, 'Exceso')}${seg(a.nPend, C.pend, 'Pendiente')}</div>
  <div class="legend" style="margin-top:8px">
    <span>${chip('deficit')} ${a.nDef} (${pct(a.nDef / tot, 0)})</span><span>${chip('adecuada')} ${a.nOk} (${pct(a.nOk / tot, 0)})</span>
    <span>${chip('exceso')} ${a.nExc} (${pct(a.nExc / tot, 0)})</span><span>${chip('pendiente')} ${a.nPend}</span></div>`;
}
function rankBars(rows, key, color, n = 8) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r[key])));
  return `<div class="bars-h">${rows.slice(0, n).map(r => `<div class="row"><span title="${esc(r.k)}">${esc(r.k)}</span>
    <div class="track"><div class="fill" style="left:0;width:${Math.abs(r[key]) / max * 100}%;background:${color}"></div></div>
    <b style="text-align:right">${sgn(r[key])}</b></div>`).join('') || '<div class="muted">Ninguna</div>'}</div>`;
}

// ------------------------------------------------------------------ vista: país
const TBL_COLS = [
  ['k', 'Cocina', r => `<b>${esc(r.k)}</b>${r.isPF ? ' <span class="chip st-proy" title="Punto físico: sugerida = modelo de cocina' + (r.cajeros ? ' + ' + r.cajeros + ' cajeros' : ' (sin cajeros, por validar)') + '">PF</span>' : ''}`], ['city', 'Ciudad'],
  ['aut', 'Autorizada'], ['act', 'Activa'], ['req', 'Sugerida'],
  ['gapAct', 'Act − Sug', r => `<span class="${r.gapAct < 0 ? 'neg' : r.gapAct > 0 ? '' : 'pos'}">${sgn(r.gapAct)}</span>`],
  ['gapAut', 'Aut − Sug', r => sgn(r.gapAut)], ['cob', 'Cobertura', r => pct(r.cob, 0)],
  ['vac', 'Vacantes'], ['retiros', 'Retiros'], ['platos', 'Platos'], ['pedidos', 'Pedidos'],
  ['prodMes', 'Platos/pers.', r => fmt(r.prodMes)], 
  ['extras_falta', 'HE falta pers.'], ['estado', 'Estado', r => chip(r.estado)],
];
let sortKey = 'gapAct', sortDir = 1;
function table(rows, id, cols = TBL_COLS, clickable = true, keepOrder = false) {
  const sorted = keepOrder ? rows : rows.slice().sort((a, b) => { const x = a[sortKey], y = b[sortKey]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
  return `<div class="tbl-wrap"><table id="${id}"><thead><tr>${cols.map(c => `<th data-k="${c[0]}" class="${['k', 'city', 'estado'].includes(c[0]) ? 'l' : ''}">${c[1]}${sortKey === c[0] ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
  <tbody>${sorted.map(r => `<tr class="${clickable ? 'click' : ''}" data-k="${esc(r.k)}">${cols.map(c => `<td class="${['k', 'city', 'estado'].includes(c[0]) ? 'l' : ''}">${c[2] ? c[2](r) : (typeof r[c[0]] === 'number' ? fmt(r[c[0]]) : (r[c[0]] ?? '<span class="na">—</span>'))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function bindTable(id, rerender) {
  document.querySelectorAll(`#${id} > thead th`).forEach(th => th.onclick = () => { const k = th.dataset.k; if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = 1; } rerender(); });
  document.querySelectorAll(`#${id} tr.click`).forEach(tr => tr.onclick = () => openKitchen(tr.dataset.k));
}
// ------------------------------------------------------------------ vista: cocina
function diagnostico(cur, prev, hist) {
  const out = [];
  if (cur?.futuro) {
    if (cur.req == null) return `<p class="muted">Sin planta sugerida para ${mlabel(cur.m)}: la cocina no tuvo operación suficiente en ${mlabel(cur.mesBase)}.</p>`;
    const g = cur.gapAct;
    return `<ul><li>Planeación de <b>${mlabel(cur.m)}</b>: con ${fmt(cur.platosBase)} platos de ${mlabel(cur.mesBase)}${cur.baseParcial ? ' (proyectados a mes completo)' : ''} el modelo sugiere <b>${cur.req} personas</b>.</li>
      <li>Hoy hay ${fmt(cur.act)} activas y ${fmt(cur.aut)} autorizadas: ${g == null ? 'sin dato de planta activa' : g < 0 ? `<b>faltan ${-g}</b> para ${mlabel(cur.m)}` : g > 0 ? `sobran ${g} frente a la sugerida` : 'la planta activa coincide con la sugerida'}.${cur.gapAut != null && cur.gapAut < 0 ? ` La autorizada está ${-cur.gapAut} por debajo de la sugerida: habría que revisar la autorización.` : ''}</li></ul>`;
  }
  if (!cur || cur.platos == null) return '<p class="muted">No hay información suficiente para generar un diagnóstico en este periodo.</p>';
  if (prev && prev.platosEq) {
    const g = cur.platosEq / prev.platosEq - 1;
    let s = `Los platos ${g >= 0 ? 'crecieron' : 'cayeron'} <b>${pct(Math.abs(g))}</b> frente a ${mlabel(prev.m)}${cur.parcial ? ' (mes parcial proyectado)' : ''}.`;
    if (cur.act != null && prev.act != null) {
      const da = cur.act - prev.act;
      s += da === 0 ? ' La planta activa se mantuvo constante.' : ` La planta activa ${da > 0 ? 'aumentó' : 'disminuyó'} en ${Math.abs(da)} persona${Math.abs(da) > 1 ? 's' : ''}.`;
    }
    out.push(s);
  }
  if (cur.prodMes != null && prev?.prodMes != null) {
    const d = cur.prodMes / prev.prodMes - 1;
    if (Math.abs(d) >= 0.03) out.push(`La productividad por persona ${d > 0 ? 'aumentó' : 'disminuyó'} ${pct(Math.abs(d))} (${fmt(prev.prodMes)} → ${fmt(cur.prodMes)} platos/persona/mes).`);
  }
  if (cur.gapAct != null) {
    if (cur.gapAct < 0) out.push(`La cocina opera con <b>${Math.abs(cur.gapAct)} persona(s) menos</b> de las sugeridas por el modelo (${cur.act} activas vs ${cur.req} sugeridas).`);
    else if (cur.gapAct > 0) out.push(`La planta activa supera la planta sugerida en <b>${cur.gapAct} persona(s)</b> (${cur.act} vs ${cur.req}).`);
    else out.push(`La planta activa coincide con la planta sugerida por el modelo (${cur.req}).`);
    if (prev?.gapAct != null && prev.gapAct !== cur.gapAct) out.push(`La brecha frente a la sugerida pasó de ${sgn(prev.gapAct)} a ${sgn(cur.gapAct)}.`);
  } else out.push('No hay planta activa reportada para este mes, por lo que no se evalúa la brecha.');
  if (cur.hpReal != null && cur.hpNec != null && !cur.parcial) {
    const d = cur.hpReal / cur.hpNec - 1;
    if (Math.abs(d) >= 0.05) out.push(`La cocina registró ${fmt(cur.hpReal)} horas productivas frente a ${fmt(cur.hpNec)} que pide el modelo para su volumen (${d > 0 ? '+' : ''}${pct(d, 0)}): ${d > 0 ? 'usa más horas que una cocina de referencia para producir lo mismo' : 'produce su volumen con menos horas que la referencia, posible sobrecarga'}.`);
  }
  if (cur.gapAut != null && cur.gapAut < 0) out.push(`La planta autorizada (${cur.aut}) está por debajo de la sugerida: ajustar solo la contratación no cerraría la brecha; habría que revisar la autorización.`);
  if (cur.vac > 0) out.push(`Hay ${cur.vac} vacante(s) abierta(s) frente a la planta autorizada.`);
  if (cur.extras_falta > 0 && cur.horas) out.push(`Se registraron ${fmt(cur.extras_falta)} horas extra justificadas por falta de personal (${pct(cur.extras_falta / cur.horas, 1)} de las horas trabajadas).`);
  // recomendación
  const last3 = hist.filter(h => h.gapAct != null).slice(-3);
  let rec = '';
  if (last3.length >= 2 && last3.every(h => h.gapAct < 0)) rec = 'El déficit se repite en los últimos meses: conviene evaluar una solicitud de personal o redistribución desde una cocina con exceso de la misma ciudad.';
  else if (last3.length >= 2 && last3.every(h => h.gapAct > 0)) rec = 'El exceso es persistente: evaluar redistribución hacia cocinas con déficit de la ciudad antes de cubrir nuevas vacantes.';
  else if (prev && cur.platosEq > prev.platosEq * 1.1 && cur.act != null && prev.act != null && cur.act <= prev.act) rec = 'El volumen crece sin aumento de planta: revisar si la capacidad actual es suficiente para sostener el volumen proyectado.';
  return `<ul>${out.map(x => `<li>${x}</li>`).join('')}</ul>${rec ? `<p style="margin:8px 0 0"><b>Recomendación:</b> ${rec}</p>` : ''}`;
}
// ------------------------------------------------------------------ vista: simulador
const SCEN = { conservador: 0.03, base: 0.08, optimista: 0.15 };
function viewSimulador() {
  renderFilters({ month: true, city: true });
  if (isFuture(S.country, S.month)) S.month = prevMonth(S.month);   // el simulador parte de un mes con platos
  const c = S.country, base = S.month, sim = S.sim;
  const model = sim.model ? D.models.models.find(m => m.id === sim.model) : modelFor(c);
  const target = addMonths(base, sim.months);
  const rowsAll = kitchenRows(rowsFor(c, base, null)).filter(r => r.platos), rows = rowsAll.filter(r => inCity(r.city, S.city));
  const mkRes = r => {
    const g = sim.perK[r.k] != null ? sim.perK[r.k] / 100 : sim.growth / 100;
    const proj = r.platosEq * (1 + g);
    const req = requerido(model.type === 'horas' ? proj * mixMult(r) : proj, model, c, target, r.k) + cajerosDe(r.k);
    const act = sim.actOverride[r.k] != null ? sim.actOverride[r.k] : r.act;
    return { k: r.k, city: r.city, platosBase: r.platosEq, g, proj, reqBase: r.reqModelo ?? r.req, req, act, aut: r.aut,
      gap: act != null ? act - req : null, gapAut: r.aut != null ? r.aut - req : null, prod: act ? proj / act : null, prodBase: r.prodMes, c: r.c };
  };
  const resAll = rowsAll.map(mkRes), res = resAll.filter(r => inCity(r.city, S.city));
  // ---- Contratación: asignación por ciudad o país (déficit y luego productividad; bajo umbral = eficiencia primero)
  const hire = sim.hire, hm = hire.manual;
  const umb = umbralesCiudad(resAll.filter(r => r.act > 0 && r.proj > 0).map(r => ({ city: r.city, prod: r.proj / r.act })));
  res.forEach(r => {
    r.faltan = r.act != null ? Math.max(0, r.req - r.act) : 0;
    r.umbral = umb.get(r.city) ?? umb.get('_pais'); r.bajo = r.prod != null && r.umbral != null && r.prod < r.umbral;
    const cpk = costoPersona(r.c, r.k, target); r.cp = cpk ? cpk.total : null;
  });
  const elegible = r => hm[r.k] == null && !r.bajo;
  const recom = list => sum(list, r => hm[r.k] != null ? hm[r.k] : (r.bajo ? 0 : r.faltan));
  const asignar = (list, pool) => {
    const a = {}; let left = pool;
    list.forEach(r => { a[r.k] = 0; if (hm[r.k] != null) { a[r.k] = hm[r.k]; left -= hm[r.k]; } });
    const el = list.filter(elegible);
    while (left > 0) {
      let best = null, bd = 0;
      for (const r of el) { const rem = r.faltan - a[r.k]; if (rem > bd || (rem === bd && rem > 0 && (r.prod ?? 0) > (best.prod ?? 0))) { best = r; bd = rem; } }
      if (!best) break; a[best.k]++; left--;
    }
    return a;
  };
  const byCity = {}; res.forEach(r => (byCity[r.city] = byCity[r.city] || []).push(r));
  const cities = Object.keys(byCity).sort();
  const pool = {}; let asg = {};
  if (hire.modo === 'pais') { const n = hire.pais != null ? hire.pais : recom(res); asg = asignar(res, n); pool.pais = n; }
  else cities.forEach(ci => { const n = hire.ciudad[ci] != null ? hire.ciudad[ci] : recom(byCity[ci]); pool[ci] = n; Object.assign(asg, asignar(byCity[ci], n)); });
  res.forEach(r => { r.asg = asg[r.k] || 0; r.actTras = r.act != null ? r.act + r.asg : null; r.faltanTras = r.act != null ? Math.max(0, r.req - r.actTras) : 0; r.costoH = r.cp != null ? r.asg * r.cp : null; });
  const hasCost = res.some(r => r.cp != null);
  const T = f => sumN(res, f);
  const tAct = sumN(res.filter(r => r.act != null), r => r.act), tReqA = sumN(res.filter(r => r.act != null), r => r.req);
  $('#content').innerHTML = planTabs() + `
  <div class="warn">Los escenarios viven solo en esta sesión del navegador. No modifican ni sobrescriben datos históricos. <span class="chip st-proy">Proyectado</span></div>
  <div class="card"><h3>Parámetros del escenario</h3>
    <div class="filters" style="justify-content:flex-start">
      <div class="f"><label>Escenario</label><select id="sScen">${['conservador', 'base', 'optimista', 'personalizado'].map(s => `<option ${sim.scenario === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="f"><label>Crecimiento platos %</label><input type="number" id="sG" step="0.5" value="${sim.growth}"></div>
      <div class="f"><label>Meses adelante</label><input type="number" id="sM" min="1" max="12" value="${sim.months}"></div>
      <div class="f"><label>Modelo de planta sugerida</label><select id="sModel">${D.models.models.map(m => `<option value="${m.id}" ${model.id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <div class="f"><label>&nbsp;</label><button class="ghost" id="sReset">Restablecer ajustes por cocina</button></div>
      <div class="f"><label>&nbsp;</label><button id="sDl">Descargar escenario</button></div>
    </div>
    <div class="note" style="margin-top:8px">Base: ${mlabel(base)}${isPartial(c, base) ? ' (proyectado a mes completo)' : ''} → Sugerida de <b>${mlabel(target)}</b> (la planta de un mes se calcula con los platos del mes anterior: los platos de ${mlabel(base)} con el crecimiento del escenario). Escenarios predefinidos: conservador +3 %, base +8 %, optimista +15 % sobre la base. Puedes fijar un crecimiento o una planta activa distinta por cocina en la tabla.</div>
  </div>
  <div class="grid g6">
    ${kpi('Platos proyectados', fmt(T(r => r.proj)), `Base ${fmt(T(r => r.platosBase))}`, C.vol)}
    ${kpi('Personas sugeridas', fmt(T(r => r.req)), `Actual ${fmt(T(r => r.reqBase))} · ${sgn(T(r => r.req) - T(r => r.reqBase))}`, C.req)}
    ${kpi('Personas activas', fmt(tAct), 'Con ajustes del escenario', C.act)}
    ${kpi('Planta autorizada', fmt(T(r => r.aut)), '', C.aut)}
    ${kpi('Déficit / exceso', `<span class="${tAct - tReqA < 0 ? 'neg' : 'pos'}">${sgn(tAct - tReqA)}</span>`, `${res.filter(r => r.gap < 0).length} cocinas en déficit`)}
    ${kpi('Contrataciones elegidas', fmt(sum(res, r => r.asg)), `Recomendado ${fmt(recom(res))}`, C.act)}
    ${hasCost ? kpi('Costo mensual de contratar', fmtCOP(T(r => r.costoH)), 'Con cargas y recargos', C.req) : ''}
    ${kpi('Déficit restante', fmt(T(r => r.faltanTras)), `${fmt(sum(res.filter(r => r.bajo && r.faltan > 0), r => r.faltan))} en eficiencia primero`)}
    ${kpi('Productividad esperada', fmt(tAct ? sumN(res.filter(r => r.act), r => r.proj) / tAct : null), 'platos/persona/mes')}
  </div>
  <div class="card"><h3>Contratación: personas por ciudad o país <span class="hint">redistribuye según déficit y productividad; las cocinas bajo el umbral quedan en “eficiencia primero”</span></h3>
    <div class="filters" style="justify-content:flex-start">
      <div class="f"><label>Definir contratación a nivel</label><select id="hMode"><option value="ciudad" ${hire.modo === 'ciudad' ? 'selected' : ''}>Ciudad</option><option value="pais" ${hire.modo === 'pais' ? 'selected' : ''}>País</option></select></div>
      ${hire.modo === 'pais' ? `<div class="f"><label>Personas a contratar (${esc(c)})</label><input type="number" id="hPais" min="0" step="1" value="${pool.pais}" style="${hire.pais != null ? 'border-color:#7A5BB5' : ''}"></div>` : ''}
      <div class="f"><label>Umbral (% mediana ciudad)</label><input type="number" id="hUmb" min="0" max="150" step="5" value="${Math.round(umbralPct() * 100)}"></div>
      <div class="f"><label>&nbsp;</label><button class="ghost" id="hReset">Volver a lo recomendado</button></div>
    </div>
    <div class="note" style="margin:8px 0">Cada persona se asigna a la cocina con más personas faltantes (ante empate, la de más platos por persona). Las cocinas con platos/persona por debajo del umbral de su ciudad no reciben personas salvo que las fuerces en la tabla de abajo. Lo no asignado queda como déficit restante. Si bajas el número de una ciudad y lo subes en otra verás el costo total al instante.</div>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Ciudad</th><th>Cocinas</th><th>Sugerida</th><th>Activa</th><th>Faltan</th><th>Eficiencia primero</th><th>Recomendado</th><th>Contratar</th><th>Asignadas</th><th>Quedan faltando</th>${hasCost ? '<th>Costo mensual</th><th>Costo evitado</th>' : ''}</tr></thead>
    <tbody>${cities.map(ci => { const L = byCity[ci], bj = L.filter(r => r.bajo && r.faltan > 0 && hm[r.k] == null), n = pool[ci] ?? sum(L, r => r.asg);
    const ev = bj.some(r => r.cp != null) ? sum(bj, r => r.faltan * (r.cp ?? 0)) : null;
    return `<tr><td class="l"><b>${esc(ci)}</b></td><td>${L.length}</td><td>${fmt(sum(L, r => r.req))}</td><td>${fmt(sumN(L, r => r.act))}</td><td>${fmt(sum(L, r => r.faltan))}</td>
    <td>${bj.length ? `<span class="chip st-exceso">${bj.length} coc. · ${fmt(sum(bj, r => r.faltan))} pers.</span>` : '—'}</td><td>${fmt(recom(L))}</td>
    <td>${hire.modo === 'ciudad' ? `<input class="cell" type="number" min="0" step="1" data-hc="${esc(ci)}" value="${n}" style="${hire.ciudad[ci] != null ? 'border-color:#7A5BB5' : ''}">` : '<span class="muted">por país</span>'}</td>
    <td><b>${fmt(sum(L, r => r.asg))}</b></td><td class="${sum(L, r => r.faltanTras) > 0 ? 'neg' : ''}">${fmt(sum(L, r => r.faltanTras))}</td>${hasCost ? `<td>${fmtCOP(sumN(L, r => r.costoH))}</td><td>${ev == null ? '—' : fmtCOP(ev)}</td>` : ''}</tr>`; }).join('')}<tr class="tot"><td class="l">TOTAL</td><td>${res.length}</td><td>${fmt(T(r => r.req))}</td><td>${fmt(tAct)}</td><td>${fmt(T(r => r.faltan))}</td><td></td><td>${fmt(recom(res))}</td><td>${fmt(sum(res, r => r.asg))}</td><td>${fmt(sum(res, r => r.asg))}</td><td>${fmt(T(r => r.faltanTras))}</td>${hasCost ? `<td>${fmtCOP(T(r => r.costoH))}</td><td>${fmtCOP(sum(res.filter(r => r.bajo && hm[r.k] == null), r => r.faltan * (r.cp ?? 0)))}</td>` : ''}</tr></tbody></table></div></div>
  <div class="card"><h3>Asignación por cocina <span class="hint">escribe “Forzar” para asignar personas manualmente (incluso bajo umbral); vacío = automático</span></h3>
  <div class="tbl-wrap"><table><thead><tr><th class="l">Cocina</th><th class="l">Ciudad</th><th>Faltan</th><th>Platos/pers.</th><th>Umbral</th><th class="l">Prioridad</th><th>Forzar</th><th>Asignadas</th><th>Act. tras contratar</th><th>Faltan tras</th>${hasCost ? '<th>Costo mensual</th>' : ''}</tr></thead>
  <tbody>${res.filter(r => r.faltan > 0 || r.asg > 0 || hm[r.k] != null).sort((a, b) => b.faltan - a.faltan || (b.prod ?? 0) - (a.prod ?? 0)).map(r => `<tr><td class="l"><b>${esc(r.k)}</b></td><td class="l">${esc(r.city)}</td><td>${fmt(r.faltan)}</td>
    <td class="${r.bajo ? 'neg' : ''}">${fmt(r.prod)}</td><td>${fmt(r.umbral)}</td><td class="l">${r.faltan <= 0 ? '—' : r.bajo ? '<span class="chip st-exceso" title="Platos por persona bajo el umbral de la ciudad: revisar tiempos y eficiencia antes de contratar">Eficiencia primero</span>' : '<span class="chip st-deficit">Contratar</span>'}</td>
    <td><input class="cell" type="number" min="0" step="1" data-hm="${esc(r.k)}" value="${hm[r.k] ?? ''}" placeholder="auto" style="${hm[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td><b>${fmt(r.asg)}</b></td><td>${fmt(r.actTras)}</td><td class="${r.faltanTras > 0 ? 'neg' : ''}">${fmt(r.faltanTras)}</td>${hasCost ? `<td>${r.costoH == null ? '—' : fmtCOP(r.costoH)}</td>` : ''}</tr>`).join('')}</tbody></table></div></div>
  <div class="card"><h3>Resultado por cocina <span class="hint">edita “Crec. %” o “Activa sim.” para ajustar una cocina</span></h3>
  <div class="tbl-wrap"><table><thead><tr><th class="l">Cocina</th><th class="l">Ciudad</th><th>Platos base</th><th>Crec. %</th><th>Platos proy.</th><th>Sug. actual</th><th>Sug. proy.</th><th>Δ sug.</th><th>Autorizada</th><th>Activa sim.</th><th>Act − Sug</th><th>Aut − Sug</th><th>Pl/pers. proy.</th></tr></thead>
  <tbody>${res.sort((a, b) => (a.gap ?? 99) - (b.gap ?? 99)).map(r => `<tr><td class="l"><b>${esc(r.k)}</b></td><td class="l">${esc(r.city)}</td><td>${fmt(r.platosBase)}</td>
    <td><input class="cell" type="number" step="0.5" data-g="${esc(r.k)}" value="${(r.g * 100).toFixed(1)}" style="${sim.perK[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td>${fmt(r.proj)}</td><td>${fmt(r.reqBase)}</td><td>${fmt(r.req)}</td><td>${sgn(r.req - r.reqBase)}</td><td>${fmt(r.aut)}</td>
    <td><input class="cell" type="number" step="1" data-a="${esc(r.k)}" value="${r.act ?? ''}" style="${sim.actOverride[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td class="${r.gap < 0 ? 'neg' : ''}">${sgn(r.gap)}</td><td>${sgn(r.gapAut)}</td><td>${fmt(r.prod)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card"><h3>Comparación de escenarios (mismo mes de proyección)</h3>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Escenario</th><th>Crecimiento</th><th>Platos</th><th>Sugeridas (${esc(model.id)})</th><th>Activas actuales</th><th>Brecha</th><th>Solicitud neta*</th></tr></thead><tbody>
    ${Object.entries(SCEN).map(([n, g]) => { const rq = sum(rows, r => requerido(r.platosEq * (1 + g) * (model.type === 'horas' ? mixMult(r) : 1), model, c, target, r.k)); const ac = sumN(rows, r => r.act); const rqA = sum(rows.filter(r => r.act != null), r => requerido(r.platosEq * (1 + g) * (model.type === 'horas' ? mixMult(r) : 1), model, c, target)); const need = sum(rows.filter(r => r.act != null), r => Math.max(0, requerido(r.platosEq * (1 + g) * (model.type === 'horas' ? mixMult(r) : 1), model, c, target) - r.act));
      return `<tr><td class="l">${n}</td><td>${pct(g, 0)}</td><td>${fmt(sum(rows, r => r.platosEq * (1 + g)))}</td><td>${fmt(rq)}</td><td>${fmt(ac)}</td><td class="${ac - rqA < 0 ? 'neg' : 'pos'}">${sgn(ac - rqA)}</td><td>${fmt(need)}</td></tr>`; }).join('')}
    </tbody></table></div><div class="note">*Solicitud neta = suma de déficits por cocina, sin compensar con excesos de otras cocinas (la redistribución se evalúa aparte).</div></div>`;

  $('#sScen').onchange = e => { sim.scenario = e.target.value; if (SCEN[sim.scenario] != null) sim.growth = SCEN[sim.scenario] * 100; viewSimulador(); };
  $('#sG').onchange = e => { sim.growth = +e.target.value; sim.scenario = 'personalizado'; viewSimulador(); };
  $('#sM').onchange = e => { sim.months = Math.max(1, +e.target.value); viewSimulador(); };
  $('#sModel').onchange = e => { sim.model = e.target.value; viewSimulador(); };
  $('#sReset').onclick = () => { sim.perK = {}; sim.actOverride = {}; sim.hire = { modo: hire.modo, pais: null, ciudad: {}, manual: {} }; viewSimulador(); };
  $('#hMode').onchange = e => { hire.modo = e.target.value; viewSimulador(); };
  $('#hReset').onclick = () => { sim.hire = { modo: hire.modo, pais: null, ciudad: {}, manual: {} }; viewSimulador(); };
  $('#hUmb').onchange = e => { S.params.umbralPct = Math.max(0, +e.target.value); viewSimulador(); };
  if ($('#hPais')) $('#hPais').onchange = e => { hire.pais = e.target.value === '' ? null : Math.max(0, +e.target.value); viewSimulador(); };
  document.querySelectorAll('input[data-hc]').forEach(i => i.onchange = () => { hire.ciudad[i.dataset.hc] = i.value === '' ? null : Math.max(0, +i.value); if (hire.ciudad[i.dataset.hc] == null) delete hire.ciudad[i.dataset.hc]; viewSimulador(); });
  document.querySelectorAll('input[data-hm]').forEach(i => i.onchange = () => { if (i.value === '') delete hire.manual[i.dataset.hm]; else hire.manual[i.dataset.hm] = Math.max(0, +i.value); viewSimulador(); });
  document.querySelectorAll('input[data-g]').forEach(i => i.onchange = () => { sim.perK[i.dataset.g] = +i.value; viewSimulador(); });
  document.querySelectorAll('input[data-a]').forEach(i => i.onchange = () => { sim.actOverride[i.dataset.a] = i.value === '' ? null : +i.value; viewSimulador(); });
  $('#sDl').onclick = () => downloadCSV(`escenario_${c}_${target}.csv`, res, [['k', 'kitchen_id'], ['city', 'ciudad'], [r => r.platosBase?.toFixed(0), 'platos_base'], [r => (r.g * 100).toFixed(1), 'crecimiento_pct'], [r => r.proj?.toFixed(0), 'platos_proyectados'], ['reqBase', 'sugeridas_actual'], ['req', 'sugeridas_proyectadas'], ['aut', 'autorizada'], ['act', 'activa_simulada'], ['gap', 'brecha_act_sug'], ['gapAut', 'brecha_aut_sug'], ['faltan', 'faltan'], [r => r.umbral?.toFixed(0), 'umbral_ciudad'], [r => r.bajo ? 'Eficiencia primero' : (r.faltan > 0 ? 'Contratar' : ''), 'prioridad'], ['asg', 'contratar_asignadas'], ['faltanTras', 'faltan_tras'], [r => r.costoH?.toFixed(0), 'costo_mensual']]);
  bindSubtabs();
}

// ------------------------------------------------------------------ vista: metodología
function viewMetodologia() {
  renderFilters({});
  const ms = D.models.models, p = P3(), m = defaultMonth('MEX');
  const cal = D.calib || {};
  const ej = (() => { const c = 'MEX', x = 10000, hr = horasReq(x, c), hpp = horasProdPersona(c, m);
    return hr == null ? '' : `Ejemplo México (${mlabel(m)}): 10.000 platos estándar → ${fmt(hr)} h productivas necesarias ÷ ${fmt(hpp, 1)} h por persona = ${fmt(hr / hpp, 2)} → <b>${requerido(x, M3(), c, m)} personas</b>.`; })();
  // ---- Explicación en lenguaje simple (con los parámetros y la calibración vigentes) ----
  const tmEj = (() => {
    const L = (D.tiempos?.marcas || []).filter(x => x.c === 'COL' && x.usada).sort((a, b) => b.platos_ok - a.platos_ok).slice(0, 12);
    if (L.length < 2) return '';
    const lento = L.reduce((a, b) => b.factor > a.factor ? b : a), rapido = L.reduce((a, b) => b.factor < a.factor ? b : a);
    return `Por ejemplo, en Colombia un plato de <b>${esc(lento.marca)}</b> toma ${fmt(lento.min_plato, 1)} min y uno de <b>${esc(rapido.marca)}</b> ${fmt(rapido.min_plato, 1)} min (promedio del país ${fmt(D.tiempos.pais.COL?.min_plato, 1)}): 100 platos de la primera cuentan como ${fmt(100 * lento.factor)} platos estándar y 100 de la segunda como ${fmt(100 * rapido.factor)}. `;
  })();
  const cm = cal.MEX, hppM = horasProdPersona('MEX', m), hppC = horasProdPersona('COL', defaultMonth('COL'));
  const ejP = 10000, ejH = cm ? cm.a + cm.b * ejP : null;
  const simple = `
  <div class="card guia">
    <h3>¿Cómo se calcula la planta? <span class="hint">explicación para cualquier persona del equipo</span></h3>
    <div class="guia-grid">
      <div>
        <h4>¿Qué responde esta herramienta?</h4>
        <p>Compara, para cada cocina y cada mes, <b>cuántas personas tenemos</b> contra <b>cuántas deberíamos tener</b> según el volumen de platos que produce. Así se ve rápido dónde falta gente (déficit), dónde sobra (exceso) y si la planta que tiene aprobada People alcanza para la operación.</p>
        <h4>Las tres plantas que verás</h4>
        <ul>
          <li><b>Autorizada:</b> las personas que People aprobó para cada cocina. Sale del reporte semanal de People (México y Colombia) y de Avatar (Perú).</li>
          <li><b>Activa:</b> las personas con contrato vigente hoy (o al cierre de cada mes) según Avatar. Se actualiza sola, cada hora.</li>
          <li><b>Sugerida:</b> las personas que el modelo recomienda según los platos que hace la cocina. Es la referencia contra la que se comparan las otras dos.</li>
        </ul>
        <h4>¿Por qué no todos los platos pesan igual?</h4>
        <p>Un plato de una marca lenta ocupa más a la cocina que uno de una marca rápida. Con los tiempos que registra el KDS en los últimos ${TM().meses} meses medimos, para cada marca, cuántos minutos de <b>cocción</b> (de “cocinando” a “empaque”) y de <b>empaque</b> (de “empaque” a “listo”) toma en promedio cada plato.</p>
        <p><b>Dejamos fuera los registros que no son confiables</b> antes de promediar:</p>
        <ul>
          <li>Órdenes con cocción de menos de ${TM().min_cook} min o empaque de menos de ${fmt(TM().min_pack * 60)} s: el cocinero no marcó el paso a tiempo.</li>
          <li>Órdenes con tiempos muy lejos del resto de su marca, por arriba o por abajo (fuera del rango intercuartílico ampliado, Q1 − ${fmt(TM().iqr_k, 1)}×IQR a Q3 + ${fmt(TM().iqr_k, 1)}×IQR): olvidos de marcar el siguiente paso, órdenes en pausa, etc.</li>
          <li>Marcas con menos de ${D.tiempos?.min_ordenes_marca ?? 100} órdenes válidas: usan el promedio del país.</li>
        </ul>
        <p>${tmEj}La suma de los platos estándar de todas sus marcas es la carga de la cocina: más que sus platos reales si vende marcas lentas y menos si vende marcas rápidas.</p>
        <h4>¿Qué se incluye?</h4>
        <p><b>Cocinas de delivery</b>, <b>puntos físicos</b> y <b>centros de producción</b>. En los puntos físicos la sugerida es el modelo de cocina; los cajeros (rol distinto a cocina) quedan en 0 mientras se valida cuántos corresponden (parámetro <code>cajeros_punto_fisico</code>). Cinnabon y eventos quedan fuera, según el Maestro de KPIs. Los centros de producción muestran su planta pero no tienen sugerida, porque no venden platos.</p>
      </div>
      <div>
        <h4>¿Cómo se obtiene la planta sugerida? En 6 pasos</h4>
        <ol class="pasos">
          <li><b>Medimos cuánto trabajo real hace cada cocina.</b> Tomamos las horas que marcó el equipo en Avatar y les quitamos lo que no es producción: ${p.alimentacion_h_turno} h de alimentación y ${p.no_productivo_min_dia} minutos diarios no productivos por turno. Lo que queda son las <i>horas productivas</i>.</li>
          <li><b>Aprendemos de las cocinas que operan bien.</b> Con los últimos ${p.calib_meses} meses vemos cuántas horas productivas necesitan las cocinas con buena calidad (IF por encima de la mediana) y sin presión de horas extra por falta de personal. Así el estándar refleja una cocina sana, no el promedio.</li>
          <li><b>Ponderamos los platos por lo que tarda cada marca.</b> Cada plato se convierte en <i>platos estándar</i> según el tiempo de cocción y empaque de su marca (ver «¿Por qué no todos los platos pesan igual?»).</li>
          <li><b>Calculamos las horas que necesita cada cocina por su volumen.</b> Toda cocina necesita unas horas fijas (jefe, segundo, apertura, cierre) más unas horas por cada plato estándar. Por eso las cocinas grandes son más eficientes por plato que las pequeñas.</li>
          <li><b>Detalle por día y franja.</b> En Planeación, el triángulo junto a la sugerida de cada cocina despliega cuántas personas pide cada franja (lunes AM, lunes PM, martes AM…). Se reparte la sugerida según los platos por día de cada franja en el mes base (AM = antes de las 15:00, PM = desde las 15:00), con la misma carga fija y pendiente del modelo de horas; el promedio de las 14 franjas es exactamente la sugerida. Se resaltan los picos y valles que se alejan ${P3().franja_outlier_pct ?? 20} % o más de ese promedio.</li>
          <li><b>La sugerida no baja de un mes a otro dentro de una ventana de ${p.ventana_sin_bajar_meses ?? 6} meses.</b> Si en alguno de los últimos ${p.ventana_sin_bajar_meses ?? 6} meses (incluido el mes que se planea) el modelo sugirió 5 personas para una cocina, ese mes no puede sugerir 4: se mantiene el máximo de la ventana. Así la planta solo baja cuando la demanda lleva ${p.ventana_sin_bajar_meses ?? 6} meses sin exigirla. La cocina muestra el cálculo puro del modelo como referencia.</li>
          <li><b>Usamos el mes anterior para planear el siguiente.</b> La planta de un mes se calcula con los platos del mes anterior: octubre explica la planta de noviembre y noviembre la de diciembre. Mientras el mes base no cierra, sus platos se proyectan a mes completo; el mes siguiente aparece en el aplicativo como <i>planeación</i>, con la planta activa y autorizada vigentes hoy.</li>
          <li><b>Convertimos horas en personas.</b> Dividimos esas horas entre lo que aporta una persona al mes según la jornada legal de su país, también sin los 30 minutos no productivos: hoy unas <b>${fmt(hppM, 0)} h en México</b> (48 h/semana) y <b>${fmt(hppC, 0)} h en Colombia</b> (42 h/semana desde julio 2026). Se redondea y ninguna cocina queda con menos de ${p.min_personas} personas. Las cocinas inactivas o con menos de ${fmt(p.platos_min_operacion)} platos en el mes no reciben sugerida (no tienen operación real).</li>
        </ol>
        ${ejH != null ? `<div class="ejemplo"><b>Ejemplo:</b> una cocina de México que hace <b>${fmt(ejP)} platos estándar al mes</b> necesita unas <b>${fmt(ejH)} horas productivas</b>. Cada persona aporta ${fmt(hppM, 0)} h, entonces ${fmt(ejH)} ÷ ${fmt(hppM, 0)} = ${fmt(ejH / hppM, 1)} → <b>planta sugerida de ${requerido(ejP, M3(), 'MEX', m)} personas</b>.</div>` : ''}
      </div>
    </div>
    <div class="guia-grid" style="margin-top:6px">
      <div>
        <h4>¿Cómo leer los resultados?</h4>
        <ul>
          <li><span class="chip st-deficit">Déficit</span> la cocina tiene <b>menos</b> personas activas que la sugerida: riesgo de sobrecarga, horas extra o caída de calidad.</li>
          <li><span class="chip st-adecuada">Adecuada</span> la planta activa coincide con la sugerida.</li>
          <li><span class="chip st-exceso">Exceso</span> la cocina tiene <b>más</b> personas que la sugerida: oportunidad de redistribuir antes de contratar.</li>
          <li><b>Activa − Sugerida</b> dice cuántas personas faltan o sobran hoy. <b>Autorizada − Sugerida</b> dice si la planta aprobada por People alcanza: si es negativa, contratar las vacantes no basta y habría que revisar la autorización.</li>
          <li><b>Cobertura</b> = activa ÷ autorizada: qué tanto de lo aprobado está realmente contratado.</li>
        </ul>
      </div>
      <div>
        <h4>Cosas a tener en cuenta</h4>
        <ul>
          <li><b>Es una referencia, no una orden.</b> La sugerida se basa en volumen y horas; no ve particularidades como una remodelación, una cocina en apertura o un cambio de menú. Úsala para priorizar conversaciones.</li>
          <li><b>El mes en curso se proyecta.</b> Si vamos en el día ${D.rows.find(r => r.parcial)?.dias_trans ?? '—'}, los platos se llevan a mes completo para no subestimar la planta del mes siguiente. Cuando el mes cierra, la sugerida se recalcula con los platos reales.</li>
          <li><b>El modelo se recalibra solo cada mes</b> con datos nuevos; por eso la sugerida de una misma cocina puede moverse un poco entre meses.</li>
          <li><b>Perú tiene pocos datos</b> para calibrar: tómalo con más cautela.</li>
          <li>Los datos faltantes se muestran como “—”, nunca como cero. Los detalles de cada fuente están en <i>Configuración › Calidad de datos</i>.</li>
        </ul>
      </div>
    </div>
  </div>
  <div class="section-title" style="margin-top:4px">Detalle técnico</div>`;
  $('#content').innerHTML = cfgTabs() + simple + `
  <div class="grid g2">
  <div class="card"><h3>Modelo 3 · Horas productivas <span class="hint">modelo por defecto</span></h3><div class="formula">1. Horas productivas = horas de Avatar − turnos ×
   (${p.alimentacion_h_turno} h alimentación + ${p.no_productivo_min_dia} min no productivos)
2. Platos estándar (tiempo de cada marca, últimos ${TM().meses} meses):
   orden válida = cocción ≥ ${TM().min_cook} min, empaque ≥ ${TM().min_pack} min
                  y ambos en [Q1 − ${TM().iqr_k}·IQR, Q3 + ${TM().iqr_k}·IQR]
                  de su país y marca
   min/plato    = Σ (cocción + empaque) / Σ platos   (órdenes válidas)
   factor marca = min/plato marca ÷ min/plato país
                  (< ${D.tiempos?.min_ordenes_marca ?? 100} órdenes válidas → factor 1)
   estándar     = Σ platos de cada marca × factor marca
   modelo       = platos × ${fmt(100 - PESO() * 100)} % + estándar × ${fmt(PESO() * 100)} %
3. Calibración por país (últimos ${p.calib_meses} meses completos):
   horas_productivas = a + b × platos modelo
   ajustada con cocinas de buen desempeño (IF ≥ mediana y
   % horas extra por falta de personal ≤ mediana)
   Perú (con horario de operación): a = horas abiertas/semana × días del mes ÷ 7 × ${P3().carga_fija?.personas_min_piso ?? 1} persona(s) en piso
   (por estación; San Isidro = cocina + sushi) y b = mediana de (horas − a) ÷ platos
4. Horas productivas por persona/mes =
   (jornada legal semanal − ${p.dias_semana} días × ${p.no_productivo_min_dia} min) × 52/12
5. Sugerida del mes M = máx(${p.min_personas}, REDONDEAR(horas necesarias
   con los platos modelo del mes M − 1 × (1 + ${p.buffer_pct} %)
   ÷ horas por persona del mes M))
   (mes M − 1 en curso → platos proyectados a mes completo)</div>
  <p class="note">${ej}</p>
  <p class="note"><b>a</b> son las horas fijas de una cocina (jefe, segundo, apertura y cierre); <b>b</b> son las horas que agrega cada plato estándar. Así el modelo refleja las economías de escala: las cocinas grandes producen más platos por hora.</p>
  <p class="note"><b>Por qué el tiempo pondera y no suma horas directas:</b> el tiempo del KDS es tiempo de reloj de la orden, no horas-persona (un cocinero atiende varias órdenes a la vez y parte del trabajo ocurre en la mise en place). Por eso se usa como peso relativo entre marcas y la conversión a horas la sigue dando la calibración con horas reales de Avatar.</p></div>
  <div class="card"><h3>Parámetros <span class="hint">recalculan toda la sesión</span></h3>
    <div class="grid g2">
      <div class="f"><label>Minutos no productivos por día</label><input type="number" id="p_np" min="0" max="120" step="5" value="${p.no_productivo_min_dia}"></div>
      <div class="f"><label>Alimentación por turno (h)</label><input type="number" id="p_al" min="0" max="2" step="0.25" value="${p.alimentacion_h_turno}"></div>
      <div class="f"><label>Días trabajados por semana</label><input type="number" id="p_ds" min="4" max="7" value="${p.dias_semana}"></div>
      <div class="f"><label>Mínimo de personas por cocina</label><input type="number" id="p_min" min="1" max="10" value="${p.min_personas}"></div>
      <div class="f"><label>Platos mínimos para tener sugerida</label><input type="number" id="p_pmo" min="0" max="3000" step="50" value="${p.platos_min_operacion}"></div>
      <div class="f"><label>Buffer ausentismo / rotación (%)</label><input type="number" id="p_buf" min="0" max="30" step="1" value="${p.buffer_pct}"></div>
      <div class="f"><label>Peso del tiempo por marca (%)</label><input type="number" id="p_peso" min="0" max="100" step="25" value="${p.tiempos?.peso_pct ?? 100}"></div>
      <div class="f"><label>Meses para calibrar</label><input type="number" id="p_cm" min="2" max="12" value="${p.calib_meses}"></div>
      <div class="f"><label>Tolerancia “adecuada” (personas)</label><input type="number" id="pTol" min="0" max="3" value="${S.params.tolerancia}"></div>
      <div class="f"><label>Umbral de platos/persona (% de la mediana de la ciudad) <span class="hint">bajo este nivel: “eficiencia primero”</span></label><input type="number" id="pUmb" min="0" max="150" step="5" value="${Math.round(umbralPct() * 100)}"></div>
${(() => { const cc = costoPersona('COL'); return cc ? `<div class="f"><label>Salario mensual por persona, Colombia (COP) <span class="hint">vacío = salario mínimo ($ ${Math.round(D.models.costos.COL.salario_base).toLocaleString('es-CO')})</span></label><input type="number" id="pCosto" min="0" step="1000" value="${cc.override ? cc.sal : ''}" placeholder="${D.models.costos.COL.salario_base}"></div>` : ''; })()}

    </div>
    <h3 style="font-size:12px;margin-top:12px">Umbrales de semáforo <span class="hint">solo colorean; no cambian cálculos</span></h3>
    <div class="grid g3">
      <div class="f"><label>Brecha país/ciudad (± % sugerida)</label><input type="number" id="uBr" min="0" max="30" step="1" value="${Math.round(UMB().brecha * 100)}"></div>
      <div class="f"><label>Cobertura verde desde (%)</label><input type="number" id="uCo" min="50" max="110" step="1" value="${Math.round(UMB().cobOk * 100)}"></div>
      <div class="f"><label>Cobertura ámbar desde (%)</label><input type="number" id="uCw" min="50" max="110" step="1" value="${Math.round(UMB().cobWarn * 100)}"></div>
    </div>
    <h3 style="font-size:12px;margin-top:12px">Modelo por país</h3>
    ${Object.keys(COUNTRIES).map(c => `<div class="f" style="margin-bottom:6px"><label>${COUNTRIES[c]}</label><select data-mc="${c}">${ms.map(mm => `<option value="${mm.id}" ${modelFor(c).id === mm.id ? 'selected' : ''}>${esc(mm.name)}</option>`).join('')}</select></div>`).join('')}
    <p class="note">Para dejar un cambio fijo, edita <span class="mono">config/capacity_models.json</span> y haz push.</p></div>
  </div>
  <div class="card"><h3>Calibración vigente por país</h3><div class="tbl-wrap"><table><thead><tr><th class="l">País</th><th class="l">Meses</th><th>Cocina-mes usadas</th><th>Horas fijas (a)</th><th>Horas por plato (b)</th><th>Platos/h prod.</th><th>R² modelo</th><th>R² simples</th><th>R² estándar</th><th>Jornada ${mlabel(m)}</th><th>H prod. por persona</th></tr></thead>
    <tbody>${Object.keys(COUNTRIES).map(c => { const k = cal[c]; return k ? `<tr><td class="l">${COUNTRIES[c]}</td><td class="l">${mlabel(k.meses[0])} – ${mlabel(k.meses.slice(-1)[0])}</td><td>${k.n} de ${k.nTotal}</td><td>${k.modo === 'horario' ? `<span title="Carga fija por horario de operación: horas abiertas × 1 persona en piso (promedio de las cocinas)">≈ ${fmt(k.a)} <small>por horario</small></span>` : fmt(k.a)}</td><td>${fmt(k.b, 4)}</td><td>${fmt(k.pph, 2)}</td><td><b>${fmt(k.r2, 2)}</b></td><td>${fmt(k.r2Simple, 2)}</td><td>${fmt(k.r2Pond, 2)}</td><td>${jornadaSemanal(c, defaultMonth(c))} h</td><td>${fmt(horasProdPersona(c, defaultMonth(c)), 1)}</td></tr>` : `<tr><td class="l">${COUNTRIES[c]}</td><td colspan="10" class="l muted">Sin datos suficientes para calibrar</td></tr>`; }).join('')}</tbody></table></div>
    <p class="note">${p._doc_jornada || ''} El benchmark usa las cocinas que operan bien (calidad y sin presión de horas extra), por lo que la planta sugerida refleja cómo trabaja una cocina sana, no el promedio.
    En los países con horario de operación cargado (hoy Perú) las horas fijas no se estiman: salen de las horas que cada cocina está abierta × 1 persona en piso por estación, y solo se estima la pendiente (b) como la mediana de las horas por plato de cada cocina-mes, para que ninguna cocina grande domine el ajuste. El R² compara qué tan bien explican las horas reales los platos simples y los platos estándar: un R² más alto con platos estándar indica que el tiempo por marca ayuda a explicar la carga de trabajo de ese país.</p></div>
  ${(() => { const cc = costoPersona('COL', null, S.month); if (!cc) return ''; const f0 = v => '$ ' + Math.round(v).toLocaleString('es-CO'), pc = v => fmt(100 * v, 1) + ' %';
    const nk = Object.keys(D.recargos || {}).filter(k => k !== '_pais').length;
    return `<div class="card"><h3>Costo de contratar una persona más · Colombia <span class="hint">${esc(cc.fuente)}</span></h3><div class="tbl-wrap"><table><thead><tr><th class="l">Concepto</th><th>Base</th><th>COP / mes</th></tr></thead><tbody>
    <tr><td class="l">${cc.override ? 'Salario mensual (dato real)' : 'Salario mínimo mensual'}</td><td></td><td>${f0(cc.sal)}</td></tr><tr><td class="l">Auxilio de transporte</td><td></td><td>${f0(cc.aux)}</td></tr>
    <tr><td class="l">Recargo nocturno (19:00–06:00)</td><td>35 % × ${pc(cc.shareNoche)} de las horas</td><td>${f0(cc.rNoc)}</td></tr>
    <tr><td class="l">Recargo dominical y festivo</td><td>${fmt(100 * cc.pctDom, 0)} % × ${pc(cc.shareDom)} de las horas</td><td>${f0(cc.rDom)}</td></tr>
    ${cc.det.map(x => `<tr><td class="l">${esc(x.label)}</td><td>${fmt(x.pct, 2)} %</td><td>${f0(x.v)}</td></tr>`).join('')}
    <tr class="tot"><td class="l"><b>Costo mensual por persona (promedio Colombia)</b></td><td></td><td><b>${f0(cc.total)}</b></td></tr></tbody></table></div>
    <p class="note">Costo de cubrir el déficit = personas que faltan frente a la sugerida (Sugerida − Activa, si es positiva) × costo mensual por persona de esa cocina. “Sin autorizar” = las que además superan las vacantes ya autorizadas (Autorizada − Activa) y requerirían nueva aprobación.
    <b>Recargos:</b> según la Ley 2466 de 2025, la jornada nocturna va de 7 p. m. a 6 a. m. (recargo 35 %) y el trabajo en domingo o festivo se paga con 90 % de recargo desde julio de 2026 (100 % desde julio de 2027); si coinciden, se suman. El valor de la hora es el salario ÷ 210 (jornada de 42 h/semana), así que el recargo mensual = salario × % de horas × porcentaje. El % de horas de cada cocina sale de sus turnos reales en Avatar (${S.month ? 'últimos 3 meses completos' : ''}; ${nk} cocinas; una cocina con menos de ${D.models.costos.COL.min_turnos_cocina} turnos usa el promedio de Colombia). Las cargas de ley (todas menos vacaciones) también se calculan sobre los recargos. Cargas para salarios menores a 10 SMMLV (empresa exonerada de salud, SENA e ICBF); no incluye dotación, bonos ni horas extra.
    Cuando tengas el salario real, escríbelo en el parámetro de arriba o edita <span class="mono">costos.COL.salario_base</span> en <span class="mono">config/capacity_models.json</span>.</p></div>`; })()}
  ${tiemposCard()}
  <div class="card"><h3>Otras fórmulas</h3><div class="formula">Platos del mes        = Σ unidades principales de pedidos Finalized (order_items)
Mes en curso         = platos / días transcurridos × días del mes
Mes de la sugerida   = mes siguiente al de los platos (rezago de un mes)
Brecha vs sugerida   = activa − sugerida      (negativo = déficit)
Cobertura de planta  = activa / autorizada   (mismas cocinas: las que tienen sugerida)
Platos/hora prod.    = platos / horas productivas reales
Platos/persona (mes) = platos_mes / activa
IF                   = 1 − Σ órdenes con queja / Σ órdenes
On Time (WTS)        = 1 − Σ órdenes con espera del domiciliario > 5 min / Σ órdenes con dato de espera
                       (solo Rappi, Uber y DiDi; sin dato si cubre < 30 % de las órdenes; feb–may 2026 sin dato)
Déficit bruto        = Σ brechas negativas por cocina   ·   Exceso bruto = Σ brechas positivas
Brecha neta          = déficit bruto + exceso bruto      (compensa cocinas: úsala con cuidado)
Productividad        = Σ platos del mes (proyectados en mes en curso) / Σ planta activa de las mismas cocinas</div></div>
  <div class="card"><h3>Vigencias</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Concepto</th><th class="l">País</th><th class="l">Desde</th><th class="l">Valor</th></tr></thead><tbody>
    ${Object.entries(p.jornada_semanal).flatMap(([c, sch]) => sch.map(x => `<tr><td class="l">Jornada legal semanal</td><td class="l">${COUNTRIES[c] || c}</td><td class="l">${x.desde}</td><td class="l">${x.h} h · ${fmt((x.h - p.dias_semana * p.no_productivo_min_dia / 60) * 52 / 12, 1)} h productivas / persona / mes</td></tr>`)).join('')}
    <tr><td class="l">Planta autorizada desde Avatar</td><td class="l">Perú</td><td class="l">2026-04</td><td class="l">Antes de esa fecha no hay histórico de autorizada en Redshift</td></tr>
    <tr><td class="l">Planta autorizada desde People</td><td class="l">México y Colombia</td><td class="l">último corte semanal de cada mes</td><td class="l">Reporte Data Vacantes</td></tr>
    <tr><td class="l">Calibración del modelo</td><td class="l">Todos</td><td class="l">últimos ${p.calib_meses} meses completos</td><td class="l">Se recalcula automáticamente con cada carga de datos</td></tr>
    <tr><td class="l">Regla de planeación</td><td class="l">Todos</td><td class="l">Siempre</td><td class="l">Sugerida del mes M = platos del mes M − 1 (oct → nov, nov → dic)</td></tr>
    <tr><td class="l">Tiempos estándar por marca</td><td class="l">Todos</td><td class="l">${D.tiempos?.desde || '—'} a ${D.tiempos?.hasta || '—'} (sin incluir)</td><td class="l">Últimos ${TM().meses} meses completos; se actualiza al cambiar de mes</td></tr>
    <tr><td class="l">On Time (WTS)</td><td class="l">Todos</td><td class="l">2026-06 (y nov-25 a ene-26)</td><td class="l">feb–may 2026 sin dato de espera del domiciliario en la fuente</td></tr>
    </tbody></table></div></div>
  <div class="card"><h3>Modelos de referencia del Excel original</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Modelo</th><th>Pendiente</th><th>Intercepto</th><th class="l">Origen</th></tr></thead>
    <tbody>${ms.filter(mm => mm.type !== 'horas').map(mm => `<tr><td class="l"><b>${esc(mm.name)}</b></td><td>${mm.slope}</td><td>${mm.intercept}</td><td class="l" style="white-space:normal;max-width:420px">${esc(mm.source)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="grid g2">
    <div class="card"><h3>Fuentes</h3><table><tbody>${Object.entries(D.meta.fuentes).map(([k, v]) => `<tr><td class="l">${k.replace('_', ' ')}</td><td class="l" style="white-space:normal">${esc(v)}</td></tr>`).join('')}</tbody></table>
      <p class="note">Datos generados: ${D.meta.generado} · Ventas hasta ${D.meta.corte_ventas}.</p></div>
    <div class="card"><h3>Buffers y On Time</h3><p class="note"><b>102 % / 105 %:</b> People autoriza personas adicionales por novedades (&lt; 102/105 %, incapacidad + 30 días, preventivos/litigios); no se suman a la planta autorizada. Si quieres que la planta sugerida ya incluya ausentismo, usa el parámetro “Buffer”.</p>
      <p class="note"><b>On Time:</b> no entra en el cálculo de la planta sugerida.</p></div>
  </div>`;
  const setP = (id, key, f = Number) => { $(id).onchange = e => { P3()[key] = f(e.target.value); calibrate(); viewMetodologia(); }; };
  bindTiempos();
  setP('#p_np', 'no_productivo_min_dia'); setP('#p_al', 'alimentacion_h_turno'); setP('#p_ds', 'dias_semana');
  setP('#p_min', 'min_personas'); setP('#p_pmo', 'platos_min_operacion'); setP('#p_buf', 'buffer_pct'); setP('#p_cm', 'calib_meses');
  $('#p_peso').onchange = e => { p.tiempos = Object.assign({}, p.tiempos, { peso_pct: Math.max(0, Math.min(100, +e.target.value)) }); calibrate(); viewMetodologia(); };
  document.querySelectorAll('select[data-mc]').forEach(sel => sel.onchange = () => { S.params.modelo[sel.dataset.mc] = sel.value; });
  $('#pTol').onchange = e => { S.params.tolerancia = Math.max(0, +e.target.value); };
  $('#pUmb').onchange = e => { S.params.umbralPct = Math.max(0, +e.target.value); };
  if ($('#pCosto')) $('#pCosto').onchange = e => { const v = +e.target.value; S.params.costoMes.COL = v > 0 ? v : null; };
  const setU = (id, key) => { $(id).onchange = e => { S.params.umbral[key] = Math.max(0, +e.target.value) / 100; }; };
  setU('#uBr', 'brecha'); setU('#uCo', 'cobOk'); setU('#uCw', 'cobWarn');
  bindSubtabs();
}

// ------------------------------------------------------------------ vista: calidad
function viewCalidad() {
  renderFilters({});
  const ms = months().filter(m => !isFuture('ALL', m));
  const cov = (c, m, f) => { const rs = D.rows.filter(r => r.c === c && r.m === m && K[r.k]?.type === 'KITCHEN' && r.platos); return rs.length ? rs.filter(f).length / rs.length : null; };
  const cell = v => v == null ? '<td class="na">—</td>' : `<td style="background:${v >= 0.95 ? '#E3F2EA' : v >= 0.5 ? '#FBF1D9' : '#F9E5E3'}">${pct(v, 0)}</td>`;
  const dup = (() => { const s = new Set(), d = []; D.rows.forEach(r => { const k = r.c + r.m + r.k; if (s.has(k)) d.push(k); s.add(k); }); return d.length; })();
  const live = D.meta.origen === 'redshift';
  $('#content').innerHTML = cfgTabs() + `
  <div class="card"><h3>Estado de las conexiones</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Fuente</th><th class="l">Estado</th><th class="l">Última actualización</th></tr></thead><tbody>
    <tr><td class="l">Redshift (ventas, IF, On Time, turnos, Avatar)</td><td class="l"><span class="conn"><i style="background:${live ? '#2E8B57' : '#B7860B'}"></i>${live ? 'En vivo vía /api/data' : 'Sin conexión: respaldo estático'}</span>${!live && D.meta.error_api ? `<div class="note">${esc(D.meta.error_api)}</div>` : ''}</td><td class="l">${String(D.meta.generado).replace('T', ' ')} UTC · ventas hasta ${D.meta.corte_ventas}</td></tr>
    <tr><td class="l">People (autorizada y vacantes MEX/COL)</td><td class="l"><span class="conn"><i style="background:#0B769F"></i>Archivo cargado en el repositorio</span></td><td class="l">${esc(D.meta.people_generado || '—')}</td></tr>
    <tr><td class="l">Maestro de KPIs (tipo de cocina)</td><td class="l"><span class="conn"><i style="background:#0B769F"></i>Archivo cargado en el repositorio</span></td><td class="l">${D.kitchens.filter(k => k.tipo_src === 'maestro').length} cocinas del maestro · ${D.kitchens.filter(k => k.tipo_src !== 'maestro').length} inferidas</td></tr>
    </tbody></table></div></div>
  <div class="grid g4">
    ${kpi('Registros cocina-mes', fmt(D.rows.length))}${kpi('Cocinas en catálogo', fmt(D.kitchens.length))}
    ${kpi('Duplicados cocina-mes', fmt(dup), dup ? 'Revisar' : 'Sin duplicados')}${kpi('Corte de ventas', D.meta.corte_ventas, 'Mes en curso marcado como parcial')}
  </div>
  <div class="card"><h3>Hallazgos</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Nivel</th><th class="l">País</th><th class="l">Detalle</th></tr></thead><tbody>
    ${D.quality.map(q => `<tr><td class="l"><span class="chip ${q.nivel === 'alta' ? 'st-deficit' : q.nivel === 'media' ? 'st-exceso' : 'st-pendiente'}">${q.nivel}</span></td><td class="l">${q.pais}</td><td class="l" style="white-space:normal">${esc(q.msg)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card"><h3>Cobertura de fuentes por país y mes <span class="hint">% de cocinas con venta que tienen el dato</span></h3>
  ${Object.keys(COUNTRIES).map(c => `<h3 style="font-size:12px;margin-top:10px">${COUNTRIES[c]}</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Fuente</th>${ms.map(m => `<th>${mlabel(m)}</th>`).join('')}</tr></thead><tbody>
    <tr><td class="l">Planta activa</td>${ms.map(m => cell(cov(c, m, r => r.act != null))).join('')}</tr>
    <tr><td class="l">Planta autorizada</td>${ms.map(m => cell(cov(c, m, r => r.aut != null))).join('')}</tr>
    <tr><td class="l">IF</td>${ms.map(m => cell(cov(c, m, r => r.if_ord))).join('')}</tr>
    <tr><td class="l">On Time (WTS)</td>${ms.map(m => cell(cov(c, m, r => calc(r).ot != null))).join('')}</tr>
    <tr><td class="l">Turnos (Avatar)</td>${ms.map(m => cell(cov(c, m, r => r.horas))).join('')}</tr></tbody></table></div>`).join('')}
  </div>`;
  bindSubtabs();
}

// ================================================================== v2 · componentes
const ST = { def: { g: '▼', t: 'Déficit' }, exc: { g: '▲', t: 'Exceso' }, ok: { g: '●', t: 'Adecuada' }, na: { g: '·', t: 'Sin dato' } };
const UMB = () => S.params.umbral;
/** Estado de una brecha agregada (país / ciudad) según % de la sugerida. */
const stGap = p => (p == null || !isFinite(p)) ? 'na' : p < -UMB().brecha ? 'def' : p > UMB().brecha ? 'exc' : 'ok';
/** Estado de cobertura (activa ÷ autorizada). */
const stCob = v => v == null ? 'na' : v > 1.10 ? 'exc' : v >= UMB().cobOk ? 'ok' : v >= UMB().cobWarn ? 'exc' : 'def';
/** Estado de una cocina: usa la tolerancia en personas (igual que la columna Estado). */
const stK = r => ({ deficit: 'def', exceso: 'exc', adecuada: 'ok', pendiente: 'na' }[r.estado] || 'na');
const stTag = (s, txt) => `<span class="st st-${s}" title="${ST[s].t}"><i>${ST[s].g}</i>${txt}</span>`;
const gapTag = (gap, s) => gap == null ? '<span class="na">—</span>' : stTag(s, sgn(gap));
const SEQ = ['#E8F3F9', '#C6E2F0', '#93C7E0', '#4FA3C9', '#1B7AA8'];   // azul informativo (secuencial)
const STBG = { def: ['#F6D5D1', '#922B21'], exc: ['#F8E7BE', '#7A5A07'], ok: ['#D3ECDD', '#1E6B43'], na: ['#F4F5F7', '#9AA3AE'] };
function seqCell(v, all, txt) {
  if (v == null || !isFinite(v)) return `<td class="hc na">—</td>`;
  const vs = all.filter(x => x != null && isFinite(x)).sort((a, b) => a - b);
  const q = vs.length > 1 ? vs.filter(x => x < v).length / (vs.length - 1) : 0.5;
  const i = Math.min(4, Math.floor(q * 5));
  return `<td class="hc" style="background:${SEQ[i]};color:${i >= 3 ? '#fff' : 'var(--ink)'}">${txt}</td>`;
}
const stCell = (s, txt) => `<td class="hc" style="background:${STBG[s][0]};color:${STBG[s][1]}"><span style="font-size:8px">${ST[s].g}</span> ${txt}</td>`;
function hero(label, color, value, detail) {
  return `<div class="hero"><div class="l">${color ? `<i style="background:${color}"></i>` : ''}${label}</div><div class="v">${value}</div><div class="d">${detail}</div></div>`;
}
const strip = items => `<div class="strip${items.length > 8 ? ' s5' : ''}">${items.map(([l, v, d]) => `<div><div class="l" title="${esc(l)}">${l}</div><b>${v}</b><small>${d || '&nbsp;'}</small></div>`).join('')}</div>`;
const bulLegend = () => `<div class="bul-leg"><span><i class="k-act"></i>Activa</span><span><i class="k-req"></i>Sugerida</span><span><i class="k-aut"></i>Autorizada</span></div>`;
/** Filas bullet: barra = activa, marca sólida = sugerida, marca punteada = autorizada. */
function bullets(items) {
  if (!items.length) return '<div class="muted">Sin datos de planta para el periodo.</div>';
  const max = Math.max(1, ...items.flatMap(i => [i.act, i.req, i.aut].filter(v => v != null))) * 1.04;
  const w = v => `${v / max * 100}%`;
  return bulLegend() + items.map(i => `<div class="bul ${i.go ? 'click' : ''}" ${i.go ? `data-go="${esc(i.go)}"` : ''} title="Activa ${fmt(i.act)} · Sugerida ${fmt(i.req)} · Autorizada ${fmt(i.aut)}">
    <div class="bl">${i.label}${i.sub ? `<small>${i.sub}</small>` : ''}</div>
    <div class="bt">${i.act != null ? `<div class="bb" style="width:${w(i.act)}"></div>` : ''}${i.aut != null ? `<i class="mk aut" style="left:${w(i.aut)}"></i>` : ''}${i.req != null ? `<i class="mk req" style="left:${w(i.req)}"></i>` : ''}</div>
    <div class="bn"><b>${fmt(i.act)}</b> / ${fmt(i.req)}</div><div class="bg">${i.tag}</div></div>`).join('');
}
function bindGo(root = document) {
  root.querySelectorAll('[data-go]').forEach(el => el.onclick = () => {
    const [t, a, b] = el.dataset.go.split('|');
    if (t === 'k') openKitchen(a); else if (t === 'city') openCity(a, b); else if (t === 'c') openCountry(a);
  });
}
function openCountry(c) { S.country = S.rc = c; S.aCity = ''; S.kitchen = null; go('resumen', true); }
function openCity(c, city) { S.country = S.rc = c; S.aCity = city; S.kitchen = null; go('resumen', true); }
function openKitchen(k) { const kk = K[k]; if (!kk) return; S.country = S.rc = kk.country; S.aCity = kk.city; S.kitchen = k; go('resumen', true); }
const flagC = c => `${FLAGS[c] || ''} ${COUNTRIES[c] || c}`;
const projNote = (c, m) => isPartial(c, m) ? `<span class="proy" title="Mes en curso: platos proyectados a mes completo (run-rate)">PROYECTADO</span>`
  : isFuture(c, m) ? `<span class="proy" title="Mes siguiente: planta sugerida con los platos de ${mlabel(prevMonth(m))}; activa y autorizada = las vigentes hoy">PLANEACIÓN</span>` : '';
const lastLabel = (lab, ms, c) => ms.map((mm, i) => isPartial(c, mm) ? `${lab[i]}*` : isFuture(c, mm) ? `${lab[i]} plan` : lab[i]);
/** Texto de platos para un mes futuro (planeación): muestra los platos base del mes anterior. */
const futPlatos = (c, m, a) => [fmt(a.platosBase), `platos de ${mlabel(prevMonth(m))}${isPartial(c, prevMonth(m)) ? ' (proyectados)' : ''}: base de la sugerida ${projNote(c, m)}`];

/** Agrega por ciudad (clave país|ciudad, nunca mezcla ciudades homónimas de países distintos). */
function cityStats(c, m, onlyCity = '') {
  const rows = rowsFor(c, m, onlyCity), prev = rowsFor(c, prevMonth(m), onlyCity);
  const g = {}, gp = {};
  rows.forEach(r => (g[r.c + '|' + r.city] = g[r.c + '|' + r.city] || []).push(r));
  prev.forEach(r => (gp[r.c + '|' + r.city] = gp[r.c + '|' + r.city] || []).push(r));
  const platosPais = {}; for (const cc of Object.keys(COUNTRIES)) platosPais[cc] = aggregate(rows.filter(r => r.c === cc)).platosEq;
  return Object.entries(g).map(([key, rs]) => {
    const [cc, city] = key.split('|'); const a = aggregate(rs), p = aggregate(gp[key] || []);
    return { key, c: cc, city, a, p, rows: rs, share: (a.platosEq && platosPais[cc]) ? a.platosEq / platosPais[cc] : null,
      growth: (!a.futuro && a.platosEq && p.platosEq) ? a.platosEq / p.platosEq - 1 : null };
  }).filter(x => x.a.platos || x.a.act);
}
/** Serie mensual para un alcance; en Foodology (ALL) un mes solo suma autorizada/activa si los 3 países tienen el dato. */
function evo(c, city) {
  const ms = months(c);
  return { ms, ev: ms.map(mm => {
    const a = aggregate(rowsFor(c, mm, city));
    if (c === 'ALL' && !city) {
      const per = Object.keys(COUNTRIES).map(cc => aggregate(rowsFor(cc, mm, '')));
      if (per.some(x => x.aut == null)) a.autK = null; else a.autK = sum(per, x => x.autBase);
    } else a.autK = a.autBase;
    return a;
  }) };
}
const lineDS = (label, data, color, ms, c, dash) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 2.5, borderDash: dash ? [5, 4] : undefined,
  segment: { borderDash: ctx => isPartial(c, ms[ctx.p1DataIndex]) ? [3, 3] : (dash ? [5, 4] : undefined) } });
function chartPersonal(el, c, ms, ev) {
  mkChart(el, { type: 'line', data: { labels: lastLabel(ms.map(mlabel), ms, c), datasets: [
    lineDS('Autorizada', ev.map(x => x.autK), C.aut, ms, c), lineDS('Activa', ev.map(x => x.actK ?? x.act), C.act, ms, c),
    lineDS('Sugerida', ev.map(x => x.reqK ?? x.req), C.req, ms, c, true)] },
    options: { scales: { x: { grid: { display: false } }, y: { ticks: { precision: 0 } } } } });
}
function chartPlatos(el, c, ms, ev) {
  mkChart(el, { type: 'bar', data: { labels: lastLabel(ms.map(mlabel), ms, c), datasets: [{ label: 'Platos', data: ev.map(x => x.futuro ? null : x.platosEq),
    backgroundColor: ms.map(mm => isPartial(c, mm) ? 'rgba(122,91,181,.4)' : C.vol), borderRadius: 4, maxBarThickness: 24 }] },
    options: { plugins: { tooltip: { callbacks: { label: ctx => `Platos: ${fmt(ctx.raw)}${isPartial(c, ms[ctx.dataIndex]) ? ' (proyectado)' : ''}` } } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true } } } });
}
function chartProd(el, c, ms, ev) {
  mkChart(el, { type: 'line', data: { labels: lastLabel(ms.map(mlabel), ms, c), datasets: [lineDS('Platos / persona / mes', ev.map(x => x.prod), '#0B769F', ms, c)] },
    options: { scales: { x: { grid: { display: false } }, y: {} } } });
}
function chartCalidad(el, c, ms, ev) {
  mkChart(el, { type: 'line', data: { labels: lastLabel(ms.map(mlabel), ms, c), datasets: [
    lineDS('IF', ev.map(x => x.ifv == null ? null : x.ifv * 100), '#156082', ms, c), lineDS('On Time (WTS)', ev.map(x => x.ot == null ? null : x.ot * 100), '#0F9ED5', ms, c, true)] },
    options: { plugins: { tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${ctx.raw == null ? 'sin dato' : fmt(ctx.raw, 2) + ' %'}` } } }, scales: { x: { grid: { display: false } }, y: { ticks: { callback: v => v + ' %' } } } } });
}
const evoCards = (pre, withQual = false) => `<div class="g3x">
  <div class="card"><h3>Personal: activa vs sugerida <span class="hint">* mes proyectado</span></h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Sugerida', 1]])}<div class="chart-box sm"><canvas id="${pre}P"></canvas></div></div>
  <div class="card"><h3>Platos terminados por mes <span class="hint">barra clara = proyección</span></h3><div class="chart-box sm"><canvas id="${pre}V"></canvas></div></div>
  <div class="card"><h3>Productividad <span class="hint">platos / persona activa / mes</span></h3><div class="chart-box sm"><canvas id="${pre}R"></canvas></div></div>
  </div>${withQual ? `<div class="card"><h3>Calidad operativa: IF y On Time <span class="hint">On Time = WTS (Rappi, Uber, DiDi); sin dato feb–may 2026</span></h3>${legend([['#156082', 'IF'], ['#0F9ED5', 'On Time (WTS)', 1]])}<div class="chart-box sm"><canvas id="${pre}Q"></canvas></div></div>` : ''}`;
function drawEvo(pre, c, city, withQual = false) {
  const { ms, ev } = evo(c, city);
  chartPersonal($(`#${pre}P`), c, ms, ev); chartPlatos($(`#${pre}V`), c, ms, ev); chartProd($(`#${pre}R`), c, ms, ev);
  if (withQual) chartCalidad($(`#${pre}Q`), c, ms, ev);
}

// ================================================================== v2 · Resumen ejecutivo
const HM_COLS = [
  ['gap', 'Brecha act − sug', -1], ['cob', 'Cobertura', -1], ['growth', 'Crec. platos', 1], ['prod', 'Platos / persona', 1],
  ['he', 'HE falta pers.', 1],
];
const hmVal = (x, k) => ({ gap: x.a.gapPct, cob: x.a.cob, growth: x.growth, prod: x.a.prod, ifv: x.a.ifv, ot: x.a.ot, he: x.a.heFaltaPct })[k];
const TOP_SORT = { gapAct: ['Déficit de personas', 1], gapPct: ['Déficit % de la sugerida', 1], platosEq: ['Platos', -1], prodMes: ['Platos por persona', -1], heFaltaPct: ['% HE por falta de personal', -1] };
function viewResumen() {
  if (!COUNTRIES[S.rc]) S.rc = COUNTRIES[S.country] ? S.country : Object.keys(COUNTRIES)[0];
  S.country = S.rc;
  renderFilters({ month: true, cc: S.rc });
  if (S.kitchen) return anCocina();
  if (S.aCity) return anCiudad();
  S.city = '';
  const c = S.rc, m = S.month, partial = isPartial(c, m);
  const rows = rowsFor(c, m, S.city), a = aggregate(rows), p = aggregate(rowsFor(c, prevMonth(m), S.city));
  const kit = kitchenRows(rows);
  const nDefK = kit.filter(r => r.gapAct < 0).length, nExcK = kit.filter(r => r.gapAct > 0).length;
  const scope = S.city ? S.city.split('|').join(', ') : COUNTRIES[c];
  // respuesta principal
  const verdict = a.gapAct == null ? 'Sin datos de planta activa para el periodo.'
    : `${isFuture(c, m) ? `Para ${mlabel(m)}, con los platos de ${mlabel(prevMonth(m))}, en` : 'En'} ${esc(scope)} faltan <b class="hl-def">${fmt(Math.abs(a.defBruto))} personas</b> en ${nDefK} cocinas y sobran <b class="hl-exc">${fmt(a.excBruto)}</b> en ${nExcK}. ${a.gapAct < 0 ? `El déficit neto es de <b>${fmt(Math.abs(a.gapAct))}</b> (${pct(Math.abs(a.gapPct), 0)} de la sugerida).` : `En neto hay <b>${fmt(a.gapAct)}</b> personas por encima de la sugerida, pero el déficit por cocina no se compensa solo: requiere redistribuir.`}`;
  // ciudades
  if (!S.hmKey) S.hmKey = 'gap';
  const cs = cityStats(c, m, S.city).filter(x => x.a.reqK);
  const cityL = cs.slice().sort((x, y) => (x.a.gapPct ?? 9) - (y.a.gapPct ?? 9));
  const col = HM_COLS.find(x => x[0] === S.hmKey);
  cs.sort((x, y) => { const vx = hmVal(x, col[0]), vy = hmVal(y, col[0]); if (vx == null) return 1; if (vy == null) return -1; return col[2] < 0 ? vx - vy : vy - vx; });
  const colVals = Object.fromEntries(HM_COLS.map(([k]) => [k, cs.map(x => hmVal(x, k))]));
  // top 10
  if (!S.topKey) S.topKey = 'gapAct';
  const [, dir] = TOP_SORT[S.topKey];
  const top = kit.filter(r => r.req != null && r.act != null && r[S.topKey] != null)
    .sort((x, y) => dir * (x[S.topKey] - y[S.topKey]) || (x.gapAct - y.gapAct)).slice(0, 10);

  $('#content').innerHTML = `
  <div class="answer"><div><div class="q">¿Tenemos la planta adecuada para el volumen que procesamos?</div><div class="a">${verdict}</div></div></div>
  <div class="hero-row">
    ${hero('Personal activo', C.act, fmt(a.actK), `Cocinas con sugerida · Avatar<br>Total Avatar ${fmt(a.act)} (incluye cocinas sin ventas del mes)`)}
    ${hero('Personal sugerido (requerido)', C.req, fmt(a.reqK), `Modelo de horas productivas<br>Platos ${partial ? 'proyectados' : 'del mes'} ponderados por tiempo de marca`)}
    ${hero('Brecha de personal', null, a.gapAct == null ? '—' : stTag(stGap(a.gapPct), sgn(a.gapAct)).replace('class="st', 'style="font-size:24px;padding:2px 12px" class="st'), `Déficit <b class="neg">${sgn(a.defBruto)}</b> · Exceso <b>${sgn(a.excBruto)}</b><br>Activa − sugerida, por cocina`)}
    ${isFuture(c, m) ? hero('Platos base de la planeación', C.vol, ...futPlatos(c, m, a)) : hero('Platos terminados', C.vol, fmt(a.platos), partial ? `Real al ${D.meta.corte_ventas}<br>Proyección del mes: <b>${fmt(a.platosEq)}</b> ${projNote(c, m)}` : `${deltaTxt(a.platosEq, p.platosEq)}<br>${fmt(a.pedidos)} pedidos`)}
  </div>
  ${strip([
    ['Planta autorizada', fmt(a.autBase), `Cocinas con sugerida · total ${fmt(a.aut)}`],
    ['Cobertura', stTag(stCob(a.cob), pct(a.cob, 0)), 'Activa ÷ autorizada'],
    ['Cocinas', fmt(a.cocinas), `${a.nDef} en déficit · ${a.nExc} en exceso`],
    ['Productividad', fmt(a.prod), `platos / persona / mes · ${fmt(a.prodDia, 1)} por día`],
  ])}
  <div class="card"><div class="card-h"><div><h3>Ciudades de ${esc(COUNTRIES[c])}</h3><div class="q">¿Qué ciudad tiene mayor déficit? Ordenado por brecha % de la sugerida · clic en una ciudad para analizarla</div></div></div>
    <div class="grid g2 city-align" style="grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:24px;align-items:start"><div>
      ${bullets(cityL.map(x => ({ label: esc(x.city), sub: `${x.a.nDef} ${x.a.nDef === 1 ? "cocina" : "cocinas"} en déficit · Aut. ${fmt(x.a.autBase)}`, act: x.a.actK, req: x.a.reqK, aut: x.a.autBase, go: `city|${x.c}|${esc(x.city)}`,
        tag: x.a.gapAct == null ? '—' : stTag(stGap(x.a.gapPct), `${sgn(x.a.gapAct)} · ${pct(x.a.gapPct, 0)}`) })))}</div>
      <div class="tbl-wrap"><table><thead><tr><th class="l">Ciudad</th><th>Cocinas</th><th>Platos</th><th>Déficit</th><th>Exceso</th><th>Cobertura</th><th>Crec. platos</th><th>Platos / pers.</th></tr></thead><tbody>
      ${cityL.map(x => `<tr class="click" data-go="city|${x.c}|${esc(x.city)}"><td class="l"><b>${esc(x.city)}</b></td><td>${x.a.cocinas}</td><td>${fmt(x.a.platosEq)}</td><td class="neg">${sgn(x.a.defBruto)}</td><td>${sgn(x.a.excBruto)}</td><td>${x.a.cob == null ? '—' : stTag(stCob(x.a.cob), pct(x.a.cob, 0))}</td><td>${x.growth == null ? '—' : sgn(x.growth * 100, 1) + ' %'}</td><td>${fmt(x.a.prod)}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="note" style="margin-top:8px">Activa, sugerida y autorizada se comparan sobre las mismas cocinas (las que tienen sugerida). Cada país usa su propio modelo calibrado.</div></div>
    <div class="card"><div class="card-h"><div><h3>Ciudades: dónde está el problema de capacidad</h3><div class="q">Clic en una ciudad para profundizar</div></div>
      <div class="f"><label>Ordenar y resaltar por</label><select id="hmKey">${HM_COLS.map(([k, t]) => `<option value="${k}" ${S.hmKey === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <div class="tbl-wrap" style="max-height:460px"><table class="hm"><thead><tr><th class="l">Ciudad</th><th>Cocinas</th><th>Platos</th><th>Act / Sug</th>${HM_COLS.map(([k, t]) => `<th class="${k === S.hmKey ? 'sel' : ''}">${t}</th>`).join('')}</tr></thead><tbody>
      ${cs.map(x => `<tr class="click" data-go="city|${x.c}|${esc(x.city)}"><td class="l"><b>${FLAGS[x.c]} ${esc(x.city)}</b></td><td>${x.a.nEval}</td><td>${fmt(x.a.platosEq)}</td><td>${fmt(x.a.actK)} / ${fmt(x.a.reqK)}</td>
        ${HM_COLS.map(([k]) => { const v = hmVal(x, k), sel = k === S.hmKey ? ' sel' : '';
          let cell;
          if (k === 'gap') cell = stCell(stGap(v), `${sgn(x.a.gapAct)} <small>(${pct(v, 0)})</small>`);
          else if (k === 'cob') cell = stCell(stCob(v), pct(v, 0));
          else cell = seqCell(v, colVals[k], k === 'growth' ? (v == null ? '—' : sgn(v * 100, 1) + ' %') : k === 'prod' ? fmt(v) : pct(v, k === 'he' ? 1 : 2));
          return cell.replace('class="hc', `class="hc${sel}`); }).join('')}</tr>`).join('')}
      </tbody></table></div>
      <div class="hm-leg"><span>${stTag('def', 'Déficit')} &lt; −${pct(UMB().brecha, 0)} de la sugerida</span><span>${stTag('ok', 'Adecuada')}</span><span>${stTag('exc', 'Exceso / atención')}</span>
        <span>Cobertura: verde ${pct(UMB().cobOk, 0)}–110 %, ámbar ≥ ${pct(UMB().cobWarn, 0)} o &gt; 110 % (más activos que autorizados)</span><span>Informativos <span class="ramp">${SEQ.map(c => `<i style="background:${c}"></i>`).join('')}</span> menor → mayor</span></div></div>
  <div class="card"><div class="card-h"><div><h3>Top 10 cocinas que requieren atención</h3><div class="q">${partial ? 'Platos proyectados a mes completo · ' : ''}clic para abrir la ficha de la cocina</div></div>
    <div class="f"><label>Ordenar por</label><select id="topKey">${Object.entries(TOP_SORT).map(([k, [t]]) => `<option value="${k}" ${S.topKey === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="tbl-wrap"><table><thead><tr><th class="l">#</th><th class="l">País</th><th class="l">Ciudad</th><th class="l">Cocina</th><th>Platos</th><th>Activa</th><th>Sugerida</th><th>Brecha</th><th>Platos / pers.</th><th>HE falta pers.</th></tr></thead><tbody>
    ${top.map((r, i) => `<tr class="click" data-go="k|${esc(r.k)}"><td class="l muted">${i + 1}</td><td class="l">${FLAGS[r.c]} ${r.c}</td><td class="l">${esc(r.city)}</td><td class="l"><b>${esc(r.k)}</b></td><td>${fmt(r.platosEq)}</td><td>${fmt(r.act)}</td><td>${fmt(r.req)}</td>
      <td>${gapTag(r.gapAct, stK(r))}</td><td>${fmt(r.prodMes)}</td><td>${pct(r.heFaltaPct, 1)}</td></tr>`).join('') || '<tr><td colspan="10" class="l muted">Sin cocinas con datos completos.</td></tr>'}
    </tbody></table></div></div>
  ${evoCards('rs')}`;
  bindGo($('#content'));
  $('#hmKey').onchange = e => { S.hmKey = e.target.value; render(); };
  $('#topKey').onchange = e => { S.topKey = e.target.value; render(); };
  drawEvo('rs', c, S.city);
}

// ================================================================== v2 · Análisis operativo (País → Ciudad → Cocina)
function crumbs() {
  const c = S.country, cs = cities(c).filter(ct => D.rows.some(r => r.c === c && r.city === ct));
  const ks = D.kitchens.filter(k => k.country === c && k.city === S.aCity && D.rows.some(r => r.k === k.id)).sort((a, b) => a.id.localeCompare(b.id));
  const lvl = S.kitchen ? 'Cocina' : S.aCity ? 'Ciudad' : 'País';
  return `<div class="crumbs"><a data-crumb="root" class="${!S.aCity ? 'cur' : ''}">${flagC(c)}</a><span class="sep">›</span>
    <select id="bcCity" class="${S.aCity && !S.kitchen ? 'cur' : ''}"><option value="">Todas las ciudades</option>${cs.map(x => `<option ${S.aCity === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    ${S.aCity ? `<span class="sep">›</span><select id="bcK" class="${S.kitchen ? 'cur' : ''}"><option value="">Todas las cocinas</option>${ks.map(k => `<option value="${esc(k.id)}" ${S.kitchen === k.id ? 'selected' : ''}>${esc(k.id)}</option>`).join('')}</select>` : ''}
    <span class="lvl">Nivel: <b>${lvl}</b> · ${mlabel(S.month)} ${projNote(c, S.month)}</span></div>`;
}
function bindCrumbs() {
  $('[data-crumb=root]').onclick = () => { S.aCity = ''; S.kitchen = null; go('resumen', true); };
  $('#bcCity').onchange = e => { S.aCity = e.target.value; S.kitchen = null; render(); };
  $('#bcK') && ($('#bcK').onchange = e => { S.kitchen = e.target.value || null; render(); });
}
function stripPersonal(a) {
  return [
    ['Planta autorizada', fmt(a.autBase), `cocinas con sugerida · total ${fmt(a.aut)}`],
    ['Planta activa', fmt(a.actK), `total Avatar ${fmt(a.act)}`],
    ['Planta sugerida', fmt(a.reqK), 'modelo horas productivas'],
    ['Brecha', a.gapAct == null ? '—' : stTag(stGap(a.gapPct), sgn(a.gapAct)), `déficit ${sgn(a.defBruto)} · exceso ${sgn(a.excBruto)}`],
    ['Productividad', fmt(a.prod), 'platos / persona / mes'],
  ];
}
function anCiudad() {
  const c = S.country, m = S.month, city = S.aCity, partial = isPartial(c, m);
  const rows = rowsFor(c, m, city), a = aggregate(rows), p = aggregate(rowsFor(c, prevMonth(m), city));
  const aPais = aggregate(rowsFor(c, m, ''));
  const kit = kitchenRows(rows).filter(r => r.platos || r.act);
  if (isFuture(c, m)) kit.forEach(r => { r.platosEq = r.platosBase; });   // planeación: volumen = mes base
  const kv = kit.filter(r => r.platosEq).sort((x, y) => y.platosEq - x.platosEq);
  const tot = sum(kv, r => r.platosEq); let acc = 0;
  const pareto = kv.map(r => { acc += r.platosEq; return { r, sh: r.platosEq / tot, cum: acc / tot }; });
  const n80 = pareto.findIndex(x => x.cum >= 0.8) + 1;
  const maxV = Math.max(1, ...kv.map(r => r.platosEq));
  const kp = kit.filter(r => r.prodMes != null).sort((x, y) => y.prodMes - x.prodMes);
  const maxPr = Math.max(1, ...kp.map(r => r.prodMes), a.prod || 0);
  const kb = kit.filter(r => r.req != null || r.act != null).sort((x, y) => (x.gapAct ?? 99) - (y.gapAct ?? 99));
  $('#content').innerHTML = `${crumbs()}
  ${strip([
    isFuture(c, m) ? ['Platos base', ...futPlatos(c, m, a)] : ['Platos de la ciudad', fmt(a.platos), partial ? `proyección ${fmt(a.platosEq)} <span class="proy">PROY</span>` : deltaTxt(a.platosEq, p.platosEq)],
    ['Participación en el país', pct(aPais.platosEq ? a.platosEq / aPais.platosEq : null, 1), `de ${fmt(aPais.platosEq)} platos de ${COUNTRIES[c]}`],
    ['Cocinas', fmt(a.cocinas), `${a.nDef} en déficit · ${a.nExc} en exceso`],
    ...stripPersonal(a)])}
  <div class="grid g2">
    <div class="card"><div class="card-h"><div><h3>¿Dónde se concentra el volumen?</h3><div class="q">Ranking de cocinas por platos${partial ? ' (proyectados)' : ''} y participación acumulada</div></div></div>
      <div class="pareto"><div><b>${kv.length}</b>cocinas con venta</div><div><b>${pct(pareto[0]?.sh, 0)}</b>la mayor (${esc(pareto[0]?.r.k || '—')})</div><div><b>${pct(pareto[Math.min(2, pareto.length - 1)]?.cum, 0)}</b>las 3 mayores</div><div><b>${n80 || '—'}</b>cocinas hacen el 80 %</div></div>
      <div class="rk h"><span></span><span>Cocina</span><span>Platos</span><span class="v">Platos</span><span class="v">% ciudad</span><span class="v">Acum.</span></div>
      ${pareto.map((x, i) => `<div class="rk click" data-go="k|${esc(x.r.k)}"><span class="n">${i + 1}</span><span class="nm" title="${esc(x.r.k)}">${esc(x.r.k)}</span><span class="tr"><i style="width:${x.r.platosEq / maxV * 100}%;background:${C.vol}"></i></span><span class="v">${fmt(x.r.platosEq)}</span><span class="v">${pct(x.sh, 0)}</span><span class="v muted">${pct(x.cum, 0)}</span></div>`).join('')}</div>
    <div class="card"><div class="card-h"><div><h3>Planta activa vs sugerida por cocina</h3><div class="q">Ordenado de mayor déficit a mayor exceso</div></div></div>
      ${bullets(kb.map(r => ({ label: esc(r.k), act: r.act, req: r.req, aut: r.aut, go: `k|${r.k}`, tag: r.req == null ? '<span class="muted" style="font-size:11px">sin sugerida</span>' : gapTag(r.gapAct, stK(r)) })))}</div>
  </div>
  <div class="grid g2" style="grid-template-columns:minmax(0,1fr)">
    <div class="card"><div class="card-h"><div><h3>Platos por persona por cocina</h3><div class="q">Platos${partial ? ' proyectados' : ''} del mes ÷ planta activa · línea punteada = ciudad (${fmt(a.prod)})</div></div></div>
      ${kp.map(r => `<div class="rk click" style="grid-template-columns:minmax(110px,160px) 1fr 60px 70px" data-go="k|${esc(r.k)}"><span class="nm">${esc(r.k)}</span><span class="tr"><i style="width:${r.prodMes / maxPr * 100}%;background:#0B769F"></i>${a.prod ? `<span class="ref" style="left:${a.prod / maxPr * 100}%"></span>` : ''}</span><span class="v"><b>${fmt(r.prodMes)}</b></span><span class="v muted">${fmt(r.act)} pers.</span></div>`).join('') || '<div class="muted">Sin datos</div>'}</div>
  </div>
  ${evoCards('ac')}
  <div class="card"><div class="card-h"><div><h3>Detalle de cocinas de ${esc(city)}</h3><div class="q">Clic en un encabezado para ordenar · en una fila para abrir la ficha</div></div><button class="ghost" id="dlC">Descargar CSV</button></div>${table(rows, 'tCity', TBL_COLS.filter(c => c[0] !== 'city'))}</div>`;
  bindCrumbs(); bindGo($('#content')); bindTable('tCity', render);
  $('#dlC').onclick = () => downloadCSV(`planta_${c}_${city}_${m}.csv`, rows, CSV_COLS);
  drawEvo('ac', c, city);
}
function anCocina() {
  const kid = S.kitchen, k = K[kid];
  const hist = D.rows.filter(r => r.k === kid).map(r => calc(r)).sort((a, b) => a.m.localeCompare(b.m));
  const cur = hist.find(h => h.m === S.month) || {}, prev = hist.find(h => h.m === prevMonth(S.month));
  const mk = D.marca_k.filter(x => x.k === kid && x.m === S.month).sort((a, b) => b.pedidos - a.pedidos);
  const totMk = sum(mk, x => x.pedidos);
  const c = cur;
  const ms = hist.map(h => h.m), lab = lastLabel(ms.map(mlabel), ms, k.country);
  $('#content').innerHTML = `${crumbs()}
  <div class="ident"><div style="flex:1"><div class="big">${esc(k.name)} <span class="mono">${esc(kid)}</span></div>
    <div class="tags"><span>${flagC(k.country)}</span><span>${esc(k.city)}</span><span>${c.isCP ? 'Centro de producción' : 'Cocina delivery'}</span><span>${k.status === 'ACTIVE' ? 'Activa' : 'Inactiva'}</span>${k.tier ? `<span>Tier ${k.tier}</span>` : ''}</div></div>
    <div style="text-align:right">${c.estado ? stTag(stK(c), ST[stK(c)].t) : ''}<div class="note">${mlabel(S.month)} ${projNote(k.country, S.month)}</div></div></div>
  ${strip([
    c.futuro ? ['Platos base', fmt(c.platosBase), `de ${mlabel(c.mesBase)}${c.baseParcial ? ' (proyectados)' : ''}`] : ['Platos terminados', fmt(c.platos), c.parcial ? `proyección ${fmt(c.platosEq)} <span class="proy">PROY</span>` : deltaTxt(c.platosEq, prev?.platosEq)],
    ['Pedidos', fmt(c.pedidos), c.dias ? `${c.dias} días con venta` : ''],
    ['Personal activo', fmt(c.act), `${deltaTxt(c.act, prev?.act) || 'Avatar'}`],
    ['Planta autorizada', fmt(c.aut), c.aut_src ? `fuente: ${c.aut_src}` : ''],
    ['Personal sugerido', c.isCP ? 'n/a' : fmt(c.req), c.isCP ? 'CP sin modelo' : c.sinOperacion ? `sin operación suficiente en ${mlabel(c.mesBase)}` : `con platos de ${mlabel(c.mesBase)}${c.baseParcial ? ' (proy.)' : ''}: ${fmt(c.platosModelo)} estándar${c.factorMix != null ? ` · mix ×${fmt(c.factorMix, 2)}` : ''}`],
    ['Brecha', gapTag(c.gapAct, stK(c)), 'activa − sugerida'],
    ['Cobertura', c.cob == null ? '—' : stTag(stCob(c.cob), pct(c.cob, 0)), 'activa ÷ autorizada'],
    ['Productividad', fmt(c.prodMes), `${fmt(c.prodDia, 1)} / día · ${fmt(c.pph, 1)} pl/h`],
  ])}
  <div class="card"><h3>Diagnóstico automático <span class="hint">generado con los datos del periodo</span></h3><div class="diag">${diagnostico(hist.find(h => h.m === S.month), prev, hist.filter(h => h.m <= S.month))}</div></div>
  <div class="grid g2">
    <div class="card"><h3>Personal por mes <span class="hint">* mes proyectado</span></h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Sugerida', 1]])}<div class="chart-box sm"><canvas id="kP"></canvas></div></div>
    <div class="card"><h3>Platos terminados por mes <span class="hint">barra clara = proyección</span></h3><div class="chart-box sm"><canvas id="kV"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Productividad <span class="hint">platos / persona activa / mes</span></h3><div class="chart-box sm"><canvas id="kR"></canvas></div></div>
    <div class="card"><h3>Marcas del mes y su tiempo <span class="hint">top 8 por pedidos</span></h3>
      <div class="tbl-wrap"><table><thead><tr><th class="l">Marca</th><th>% pedidos</th><th>Min / plato</th><th>Factor</th></tr></thead><tbody>
      ${mk.map(x => { const t = tmOf(k.country, x.marca); return `<tr><td class="l" style="white-space:normal">${esc(x.marca)}</td><td>${pct(x.pedidos / totMk, 0)}</td><td>${t?.usada ? fmt(t.min_plato, 1) : '<span class="na">—</span>'}</td><td>${t?.usada ? `<b>×${fmt(t.factor, 2)}</b>` : '<span class="na" title="Sin estándar propio: usa el promedio del país">×1,00</span>'}</td></tr>`; }).join('') || '<tr><td colspan="4" class="l muted">Sin ventas</td></tr>'}
      </tbody></table></div>
      <div class="note" style="margin-top:6px">Mix del mes: <b>${c.factorMix != null ? '×' + fmt(c.factorMix, 2) : '—'}</b> (platos estándar ÷ platos). Mayor a 1: la cocina vende marcas más lentas que el promedio del país.</div></div>
  </div>
  ${(() => { const eq = equipos(c); if (!eq) return ''; return `<div class="card"><h3>Equipos de la cocina <span class="hint">personas por cargo (Avatar) y platos por marca · la sugerida de la cocina completa se reparte según los platos ponderados del mes base (mínimo 1 por equipo)</span></h3>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Equipo</th><th class="l">Marcas</th><th>Personas activas</th><th>Sugerida</th><th>Brecha</th><th>Platos</th><th>Platos / persona</th></tr></thead><tbody>
    ${eq.map(e => `<tr><td class="l"><b>${esc(e.label)}</b></td><td class="l" style="white-space:normal;max-width:420px">${esc(e.marcas)}</td><td>${fmt(e.act)}</td><td>${fmt(e.req)}</td><td>${sgn(e.gap)}</td><td>${fmt(e.platos)}</td><td>${fmt(e.prod)}</td></tr>`).join('')}
    </tbody></table></div></div>`; })()}
  <div class="card"><h3>Detalle mensual <button class="ghost" id="dlK">Descargar CSV</button></h3>${table(hist.slice().reverse(), 'tK', [['m', 'Mes', r => `${mlabel(r.m)}${r.parcial ? '<span class="badge p">proyectado</span>' : ''}`], ['aut', 'Aut.'], ['act', 'Activa'], ['req', 'Sug.'], ['gapAct', 'Brecha', r => sgn(r.gapAct)], ['vac', 'Vac.'], ['retiros', 'Retiros'], ['platos', 'Platos'], ['pedidos', 'Pedidos'], ['prodMes', 'Pl/pers.', r => fmt(r.prodMes)], ['extras_falta', 'HE falta'], ['estado', 'Estado', r => chip(r.estado)]], false, true)}</div>`;
  bindCrumbs();
  $('#dlK').onclick = () => downloadCSV(`cocina_${kid}.csv`, hist, [['m', 'mes'], ['aut', 'autorizada'], ['act', 'activa'], ['req', 'sugerida'], ['gapAct', 'brecha'], ['vac', 'vacantes'], ['retiros', 'retiros'], ['platos', 'platos'], [r => r.platosEq?.toFixed(0), 'platos_proyectados'], ['pedidos', 'pedidos'], [r => r.prodMes?.toFixed(1), 'platos_persona'], [r => r.ifv?.toFixed(4), 'if'], [r => r.ot?.toFixed(4), 'on_time_wts'], ['estado', 'estado']]);
  const ev = hist.map(h => Object.assign({}, h, { autK: h.aut, actK: h.act, reqK: h.req, prod: h.prodMes }));
  chartPersonal($('#kP'), k.country, ms, ev); chartPlatos($('#kV'), k.country, ms, ev); chartProd($('#kR'), k.country, ms, ev); 
}
// ================================================================== v2 · Planeación de planta
const CSV_COLS = [['c', 'pais'], ['m', 'mes'], ['k', 'kitchen_id'], ['city', 'ciudad'], ['aut', 'autorizada'], ['act', 'activa'], ['req', 'sugerida'], ['gapAct', 'brecha_act_sug'], ['gapAut', 'brecha_aut_sug'], [r => r.cob?.toFixed(3), 'cobertura'], ['vac', 'vacantes'], ['retiros', 'retiros'], ['platos', 'platos'], [r => r.platosEq?.toFixed(0), 'platos_proyectados'], [r => r.factorMix?.toFixed(3), 'factor_complejidad'], [r => r.platosModelo?.toFixed(0), 'platos_modelo'], ['pedidos', 'pedidos'], [r => r.prodMes?.toFixed(1), 'platos_persona_mes'], [r => r.prodDia?.toFixed(2), 'platos_persona_dia'], [r => r.ifv?.toFixed(4), 'if'], [r => r.ot?.toFixed(4), 'on_time_wts'], ['extras_falta', 'horas_extra_falta_personal'], ['porContratar', 'personas_por_contratar'], [r => r.prodBase?.toFixed(0), 'platos_por_persona_base'], [r => r.umbral?.toFixed(0), 'umbral_ciudad'], ['prioridad', 'prioridad'], ['sinAutorizar', 'personas_sin_autorizar'], [r => r.costoMes?.toFixed(0), 'costo_mensual_contratar'], ['estado', 'estado']];
const subtabs = (cur, items, attr) => `<div class="subtabs">${items.map(([k, t]) => `<a ${attr}="${k}" class="${cur === k ? 'on' : ''}">${t}</a>`).join('')}</div>`;
const planTabs = () => subtabs(S.planTab, [['planta', 'Planta sugerida por cocina'], ['sim', 'Simulador de escenarios']], 'data-pt');
const cfgTabs = () => subtabs(S.cfgTab, [['metodologia', 'Metodología'], ['calidad', 'Calidad de datos']], 'data-ct');
function bindSubtabs() {
  document.querySelectorAll('[data-pt]').forEach(a => a.onclick = () => { S.planTab = a.dataset.pt; render(); });
  document.querySelectorAll('[data-ct]').forEach(a => a.onclick = () => { S.cfgTab = a.dataset.ct; render(); });
}
// ------------------------------------------------------------------ cocinas con dos equipos (San Isidro: cocina + sushi)
/** Reparto de una cocina en equipos: personas por cargo (Avatar) y platos por marca. Sin planta sugerida por equipo:
 *  las horas de los turnos no se pueden separar, así que la sugerida se calcula para la cocina completa. */
function equipos(r) {
  const sp = D.splits?.[r.k]; if (!sp) return null;
  const sh = x => (x && x.platos && x.sp?.platos != null) ? x.sp.platos / x.platos : null;
  const s = r.futuro ? sh(IDX.get(r.k + '|' + prevMonth(r.m))) : sh(r);
  const actS = r.sp?.act ?? null, actC = r.act != null && actS != null ? r.act - actS : null;
  // Sugerida por equipo: horas necesarias de cada estación (carga fija por horario + pendiente × platos del mes base);
  // la sugerida de la cocina completa se reparte en proporción a esas horas.
  const base = IDX.get(r.k + '|' + prevMonth(r.m));
  const cal = D.calib?.[r.c];
  let reqS = null, reqC = null;
  if (r.req != null && base && base.platos && base.sp?.platos != null) {
    const pondS = base.sp.pond ?? base.sp.platos, pondC = (base.platos_pond ?? base.platos) - pondS;
    const xS = (1 - PESO()) * base.sp.platos + PESO() * pondS, xC = (1 - PESO()) * (base.platos - base.sp.platos) + PESO() * pondC;
    let hS, hC;
    if (cal?.modo === 'horario' && aHorario(r.k, r.m, 'sushi') != null) { hS = aHorario(r.k, r.m, 'sushi') + cal.b * xS; hC = aHorario(r.k, r.m, 'cocina') + cal.b * xC; }
    else { const t = (base.platos_pond ?? base.platos); hS = pondS / t; hC = pondC / t; }
    const share = hS / (hS + hC);
    reqS = Math.max(sp.sushi.min ?? 1, Math.round(r.req * share)); reqC = Math.max(sp.cocina.min ?? 1, r.req - reqS);
  }
  const tol = S.params.tolerancia || 0;
  const mk = (id, label, act, f, marcas, req) => {
    const gap = act != null && req != null ? act - req : null;
    const estado = gap == null ? 'pendiente' : gap < -tol ? 'deficit' : gap > tol ? 'exceso' : 'adecuada';
    const platos = r.platos != null && s != null ? r.platos * f : null, eq = r.platosEq != null && s != null && !r.futuro ? r.platosEq * f : null;
    return { id, label, act, req, gap, estado, platos, prod: eq != null && act ? eq / act : null, marcas };
  };
  return [mk('cocina', sp.cocina.label, actC, 1 - (s ?? 0), 'Todas las demás marcas', reqC), mk('sushi', sp.sushi.label, actS, s ?? 0, sp.sushi.marcas.map(m => m.replace(/\b\w/g, c => c.toUpperCase())).join(' · '), reqS)];
}
S.expand = new Set();
/** Inserta, bajo cada cocina con dos equipos de la tabla de planeación, sus dos filas desplegables. */
function splitRows(tableId, cols) {
  const tb = document.querySelector(`#${tableId} tbody`); if (!tb) return;
  const na = '<span class="na">—</span>';
  [...tb.rows].forEach(tr => {
    const kid = tr.dataset.k; if (!D.splits?.[kid]) return;
    const r = calc(IDX.get(kid + '|' + S.month)); const eq = equipos(r); if (!eq) return;
    const open = S.expand.has(kid), first = tr.cells[0];
    first.innerHTML = `<span class="tg" data-tg="${esc(kid)}" role="button" tabindex="0">${open ? '▾' : '▸'}</span> ${first.innerHTML}`;
    tr.classList.add('has-sub');
    const html = eq.map(e => `<tr class="sub" data-sub="${esc(kid)}" style="${open ? '' : 'display:none'}">${cols.map((c, i) => {
      const k = c[0]; let v = na;
      if (i === 0) return `<td class="l sub-name" title="${esc(e.marcas)}">${esc(e.label)}</td>`;
      if (k === 'city') v = esc(r.city); else if (k === 'act') v = fmt(e.act); else if (k === 'req') v = fmt(e.req); else if (k === 'gapAct') v = e.gap == null ? na : `<span class="${e.gap < 0 ? 'neg' : e.gap > 0 ? '' : 'pos'}">${sgn(e.gap)}</span>`; else if (k === 'estado') v = chip(e.estado); else if (k === 'platos') v = e.platos == null ? na : fmt(e.platos); else if (k === 'prodMes') v = e.prod == null ? na : fmt(e.prod);
      return `<td class="${['k', 'city', 'estado'].includes(k) ? 'l' : ''}">${v}</td>`; }).join('')}</tr>`).join('');
    tr.insertAdjacentHTML('afterend', html);
  });
  tb.querySelectorAll('[data-tg]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const k = b.dataset.tg, open = !S.expand.has(k); open ? S.expand.add(k) : S.expand.delete(k);
    b.textContent = open ? '▾' : '▸'; tb.querySelectorAll(`tr[data-sub="${CSS.escape(k)}"]`).forEach(x => x.style.display = open ? '' : 'none');
  });
}

// ------------------------------------------------------------------ sugerida por día y franja (AM / PM)
const DIAS_FR = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
/** Reparte la sugerida del mes en 14 franjas (7 días × AM/PM) según la demanda típica de cada una en el mes base.
 *  Horas de la franja = carga fija diaria / 2 + pendiente × platos ponderados por día de esa franja (mismo modelo de horas).
 *  Personas de la franja = sugerida × horas de la franja ÷ promedio de horas de las 14 franjas → su promedio simple es la sugerida. */
function sugFranjas(r) {
  if (r.req == null) return null;
  const base = IDX.get(r.k + '|' + prevMonth(r.m)); if (!base?.fr) return null;
  const cal = D.calib?.[r.c]; if (!cal) return null;
  const mm = mixMult(base), a = cal.modo === 'horario' ? (aHorario(r.k, r.m) ?? cal.a) : cal.a, aSlot = a / diasDelMes(r.m) / 2;
  const x = base.fr.p.map((p, i) => base.fr.d[i] ? p / base.fr.d[i] * mm : null);      // platos ponderados por día de esa franja
  const h = x.map(v => v == null ? null : Math.max(0, aSlot + cal.b * v));
  const ok = h.filter(v => v != null); if (ok.length < 4) return null;
  const mean = ok.reduce((p, q) => p + q, 0) / ok.length; if (!(mean > 0)) return null;
  const cj = r.cajeros || 0, vals = h.map(v => v == null ? null : cj + (r.req - cj) * v / mean);
  const thr = (P3().franja_outlier_pct ?? 20) / 100;
  const flag = vals.map(v => v == null ? 0 : v >= r.req * (1 + thr) ? 1 : v <= r.req * (1 - thr) ? -1 : 0);
  return { vals, x, flag, avg: vals.filter(v => v != null).reduce((p, q) => p + q, 0) / vals.filter(v => v != null).length, base: base.m, thr: thr * 100 };
}
S.expandFr = new Set();
function franjaHtml(r, f) {
  const f1 = v => v == null ? '<span class="na">—</span>' : fmt(v, 1);
  const cell = (i, v, cls = '') => `<div class="c ${cls} ${f.flag[i] > 0 ? 'hi' : f.flag[i] < 0 ? 'lo' : ''}${i % 2 ? ' pm' : ''}">${v}</div>`;
  const head = DIAS_FR.map(d => `<div class="d">${d}</div>`).join('');
  const sub = DIAS_FR.map(() => '<div class="s">AM</div><div class="s pm">PM</div>').join('');
  const nHi = f.flag.filter(x => x > 0).length, nLo = f.flag.filter(x => x < 0).length;
  return `<div class="fr-wrap"><div class="fr-h"><span><b>Sugerida por día y franja</b> · ${esc(r.k)} · base ${mlabel(f.base)} · promedio de las franjas <b>${fmt(f.avg, 1)}</b> = sugerida (${fmt(r.req)})</span>
      <span class="fr-leg"><i class="hi"></i> pico (≥ +${f.thr}% de la sugerida) · <i class="lo"></i> valle (≤ −${f.thr}%)</span></div>
    <div class="frg"><div class="lab"></div>${head}<div class="lab"></div>${sub}
      <div class="lab">Personas sugeridas</div>${f.vals.map((v, i) => cell(i, f1(v), 'v')).join('')}
      <div class="lab">Platos ponderados / día</div>${f.x.map((v, i) => `<div class="c m${i % 2 ? ' pm' : ''}">${v == null ? '<span class="na">—</span>' : fmt(v)}</div>`).join('')}</div>
    <div class="fr-n">${nHi || nLo ? `${nHi} franja(s) pico y ${nLo} valle.` : 'Sin franjas atípicas.'} AM = pedidos antes de las ${D.meta?.franja_corte_h ?? 15}:00; PM = desde las ${D.meta?.franja_corte_h ?? 15}:00. Franjas sin venta en el mes base aparecen con “—” y no entran al promedio.</div></div>`;
}
/** Agrega a la columna Sugerida de la tabla de planeación un desplegable con el detalle por día y franja. */
function franjaRows(tableId, cols) {
  const tb = document.querySelector(`#${tableId} tbody`); if (!tb) return;
  const ri = cols.findIndex(c => c[0] === 'req'); if (ri < 0) return;
  [...tb.rows].forEach(tr => {
    const kid = tr.dataset.k; if (!kid || tr.classList.contains('sub')) return;
    const r = calc(IDX.get(kid + '|' + S.month) || {}); const f = sugFranjas(r); if (!f) return;
    const open = S.expandFr.has(kid), td = tr.cells[ri];
    td.innerHTML = `<span class="tg" data-fr="${esc(kid)}" role="button" tabindex="0" title="Ver la sugerida por día y franja">${open ? '▾' : '▸'}</span>${td.innerHTML}`;
    tr.insertAdjacentHTML('afterend', `<tr class="fdet" data-fdet="${esc(kid)}" style="${open ? '' : 'display:none'}"><td colspan="${cols.length}">${franjaHtml(r, f)}</td></tr>`);
  });
  const sync = () => { const all = tb.querySelectorAll('[data-fr]'), n = [...all].filter(b => S.expandFr.has(b.dataset.fr)).length; const b = $('#frAll'); if (b) b.textContent = all.length && n === all.length ? 'Contraer detalle por franja' : 'Expandir detalle por franja'; };
  tb.querySelectorAll('[data-fr]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const k = b.dataset.fr, open = !S.expandFr.has(k); open ? S.expandFr.add(k) : S.expandFr.delete(k);
    b.textContent = open ? '▾' : '▸'; tb.querySelectorAll(`tr[data-fdet="${CSS.escape(k)}"]`).forEach(x => x.style.display = open ? '' : 'none'); sync();
  });
  const all = $('#frAll'); if (all) all.onclick = () => {
    const bs = [...tb.querySelectorAll('[data-fr]')], open = !bs.every(b => S.expandFr.has(b.dataset.fr));
    bs.forEach(b => { open ? S.expandFr.add(b.dataset.fr) : S.expandFr.delete(b.dataset.fr); b.textContent = open ? '▾' : '▸'; });
    tb.querySelectorAll('tr.fdet').forEach(x => x.style.display = open ? '' : 'none'); sync();
  };
  sync();
}
/** Fila de totales al inicio de la tabla de planta (suma de lo que se ve en la tabla). */
function totalRow(rows, cols, a) {
  const tot = k => { const v = rows.map(r => r[k]).filter(x => typeof x === 'number'); return v.length ? v.reduce((p, q) => p + q, 0) : null; };
  const cell = (k, i) => {
    if (i === 0) return 'TOTAL';
    if (['k', 'city', 'c', 'estado', 'util', 'factorMix', 'pph', 'prodBase', 'umbral', 'prioridad'].includes(k)) return '';
    if (k === 'gapAct' || k === 'gapAut') return sgn(tot(k));
    if (k === 'costoMes') return tot(k) == null ? '' : fmtCOP(tot(k));
    if (k === 'costoPorPersona') return a.porContratar ? fmtCOP(a.costoMes / a.porContratar) : '';
    if (k === 'cob') return pct(a.cob, 0);
    if (k === 'prodMes') return fmt(a.prod);
    return fmt(tot(k));
  };
  return `<tr class="tot">${cols.map((c, i) => `<td class="${i === 0 || ['k', 'city', 'c', 'estado', 'prioridad'].includes(c[0]) ? 'l' : ''}">${cell(c[0], i)}</td>`).join('')}</tr>`;
}
function viewPlaneacion() {
  if (S.planTab === 'sim') { viewSimulador(); bindSubtabs(); return; }
  const c = S.country;
  renderFilters({ month: true, city: true, cc: c });
  const m = S.month;
  const rows = rowsFor(c, m, S.city), a = aggregate(rows);
  const cp = costoPersona(c, null, m);
  const na = '<span class="na">—</span>';
  const POR_COLS = [['porContratar', 'Por contratar', r => r.porContratar == null ? na : r.porContratar ? `<b>${fmt(r.porContratar)}</b>` : '0'],
    ['sinAutorizar', 'Sin autorizar', r => r.sinAutorizar == null ? na : fmt(r.sinAutorizar)],
    ['prodBase', 'Platos/pers.', r => r.prodBase == null ? na : `<span class="${r.bajoUmbral ? 'neg' : ''}" title="Platos de ${mlabel(r.mesBase)} ÷ personas activas">${fmt(r.prodBase)}</span>`],
    ['umbral', 'Umbral ciudad', r => r.umbral == null ? na : fmt(r.umbral)],
    ['prioridad', 'Prioridad', r => r.prioridad == null ? na : r.prioridad === 'Contratar' ? '<span class="chip st-deficit">Contratar</span>' : '<span class="chip st-exceso" title="Hace menos platos por persona que el umbral de su ciudad: revisar tiempos y eficiencia antes de contratar">Eficiencia primero</span>']];
  const COSTO_COLS = cp ? [['costoPorPersona', 'Costo por persona', r => r.costoPorPersona == null ? na : fmtCOP(r.costoPorPersona)],
    ['costoMes', 'Costo mensual', r => r.costoMes == null ? na : `<span title="${esc(`${fmt(r.porContratar)} persona(s) × ${fmtCOP(r.costoPorPersona)}`)}">${r.costoMes ? fmtCOP(r.costoMes) : '$ 0'}</span>`]] : [];
  const base = (c === 'ALL' ? [['c', 'País', r => `${FLAGS[r.c]} ${r.c}`], ...TBL_COLS] : TBL_COLS).filter(x => x[0] !== 'prodMes'), ix = base.findIndex(x => x[0] === 'gapAut') + 1;
  const cols = [...base.slice(0, ix), ...POR_COLS, ...COSTO_COLS, ...base.slice(ix)];
  $('#content').innerHTML = `${planTabs()}
  <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><div class="note" style="font-size:12px">Sugerida de <b>${mlabel(m)}</b> calculada con los platos de <b>${mlabel(prevMonth(m))}</b>${isPartial(c, prevMonth(m)) ? ` (proyectados a mes completo con datos al ${D.meta.corte_ventas})` : ''}.${isFuture(c, m) ? ' Activa y autorizada: las vigentes hoy.' : ''} ${projNote(c, m)}</div></div>
  ${strip([
    ['Autorizada · cocinas', fmt(a.autBase), baseDet(a, 'aut')],
    ['Activa · cocinas', fmt(a.actBase), baseDet(a, 'act')],
    ['Sugerida', fmt(a.req), `${a.nEval} cocinas evaluadas`],
    ['Personas por cubrir', `<span class="neg">${fmt(Math.abs(a.defBruto ?? 0))}</span>`, `déficit en ${a.nDef} cocinas`],
    ['Personas redistribuibles', fmt(a.excBruto), `exceso en ${a.nExc} cocinas`],
    ['Autorización insuficiente', fmt(a.nAutInsuf), 'cocinas con autorizada < sugerida'],
    ...(cp ? [['Costo de cubrir el déficit', `<span>${fmtCOP(a.costoMes)}</span>`, `por mes · ${fmt(a.porContratar)} personas${a.sinAutorizar ? ` · ${fmt(a.sinAutorizar)} sin autorizar` : ''}`]] : []),
  ])}
  <div class="card"><div class="card-h"><div><h3>Planta por cocina</h3><div class="q">Clic en un encabezado para ordenar · faltantes = “—”, nunca cero</div></div><div style="display:flex;gap:8px"><button class="ghost" id="frAll">Expandir detalle por franja</button><button class="ghost" id="dl">Descargar CSV</button></div></div>${table(rows, 'tPlan', cols, false).replace('</thead>', totalRow(rows, cols, a) + '</thead>')}</div>`;
  bindSubtabs(); bindGo($('#content')); bindTable('tPlan', render); franjaRows('tPlan', cols); splitRows('tPlan', cols);
  $('#dl').onclick = () => downloadCSV(`planta_${c}_${m}.csv`, rows, CSV_COLS);
}

// ================================================================== tiempos estándar por marca
const TM = () => Object.assign({ meses: 3, min_cook: 1, min_pack: 0.25, iqr_k: 1.5 }, D.meta.tiempos_cfg || {});
const tmOf = (c, marca) => (D.tiempos?.marcas || []).find(x => x.c === c && x.marca === marca);
function tiemposCard() {
  const T = D.tiempos; if (!T || !T.marcas?.length) return '<div class="card"><h3>Tiempos estándar por marca</h3><p class="muted">Sin datos de tiempos.</p></div>';
  const c = S.tmC || 'COL', P = T.pais[c] || {};
  const L = T.marcas.filter(x => x.c === c).sort((a, b) => b.ordenes - a.ordenes);
  return `<div class="card" id="tmCard"><div class="card-h"><div><h3>Tiempos estándar por marca</h3><div class="q">Órdenes de ${T.desde} a ${T.hasta} (sin incluir) · cocción = cocinando → empaque · empaque = empaque → listo</div></div>
    <div style="display:flex;gap:8px;align-items:flex-end"><div class="f"><label>País</label><select id="tmC">${Object.keys(COUNTRIES).map(k => `<option value="${k}" ${c === k ? 'selected' : ''}>${COUNTRIES[k]}</option>`).join('')}</select></div><button class="ghost" id="tmDl">Descargar CSV</button></div></div>
    ${strip([['Min por plato · país', fmt(P.min_plato, 2), 'promedio ponderado por platos, marcas full service'], ['Cocción por orden', fmt(P.cook_ord, 1) + ' min', 'órdenes válidas'], ['Empaque por orden', fmt(P.pack_ord, 1) + ' min', 'órdenes válidas'],
      ['Órdenes válidas', pct(P.ordenes ? P.ordenes_ok / P.ordenes : null, 1), `${fmt(P.ordenes - P.ordenes_ok)} descartadas como atípicas`], ['Marcas con estándar propio', `${L.filter(x => x.usada).length} de ${L.length}`, `mínimo ${T.min_ordenes_marca} órdenes válidas`]])}
    <div class="tbl-wrap" style="max-height:420px;margin-top:10px"><table><thead><tr><th class="l">Marca</th><th>Órdenes</th><th>% descartadas</th><th>Cocción / orden</th><th>Empaque / orden</th><th>Platos / orden</th><th>Min / plato</th><th>Factor vs país</th></tr></thead><tbody>
    ${L.map(x => `<tr><td class="l">${esc(x.marca)}</td><td>${fmt(x.ordenes)}</td><td>${pct(x.ordenes ? 1 - x.ordenes_ok / x.ordenes : null, 1)}</td><td>${fmt(x.cook_ord, 1)}</td><td>${fmt(x.pack_ord, 1)}</td><td>${fmt(x.platos_orden, 2)}</td><td>${fmt(x.min_plato, 2)}</td>
      <td>${x.turbo ? `<b>×${fmt(x.factor, 2)}</b> <span class="na" title="Marca Turbo: no se penaliza la preparación previa (MEP). Usa el estándar de: ${esc(x.ref)}. Medido propio: ×${fmt(x.factor_propio, 2)}">= ${esc(x.ref)}</span>` : x.usada ? `<b>×${fmt(x.factor, 2)}</b>` : '<span class="na" title="Menos órdenes válidas que el mínimo: usa el promedio del país">×1,00 (pocas órdenes)</span>'}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="note" style="margin-top:6px">Las marcas que vendieron en la ventana pero no tienen tiempos registrados (por ejemplo, ventas de mostrador “Pase”) usan factor 1. El factor se aplica igual a todos los meses del histórico para que los cambios mes a mes reflejen volumen y mezcla de marcas, no cambios en el estándar.</div></div>`;
}
function bindTiempos() {
  $('#tmC') && ($('#tmC').onchange = e => { S.tmC = e.target.value; const el = $('#tmCard'); el.outerHTML = tiemposCard(); bindTiempos(); });
  $('#tmDl') && ($('#tmDl').onclick = () => downloadCSV('tiempos_estandar_marca.csv', D.tiempos.marcas, [['c', 'pais'], ['marca', 'marca'], ['ordenes', 'ordenes'], ['ordenes_ok', 'ordenes_validas'], [r => r.cook_ord?.toFixed(2), 'coccion_min_orden'], [r => r.pack_ord?.toFixed(2), 'empaque_min_orden'], [r => r.platos_orden?.toFixed(2), 'platos_orden'], [r => r.min_plato?.toFixed(3), 'min_plato'], [r => r.factor?.toFixed(3), 'factor'], [r => r.usada ? 'si' : 'no', 'estandar_propio']]));
}

// ================================================================== v2 · Configuración
function viewConfig() {
  if (S.cfgTab === 'calidad') viewCalidad(); else viewMetodologia();
  bindSubtabs();
}

// ================================================================== router
const TITLES = { resumen: 'Resumen ejecutivo', planeacion: 'Planeación de planta', config: 'Configuración' };
function go(view, keep) {
  if (view === 'resumen' && !keep) { S.aCity = ''; S.kitchen = null; }
  if (view === 'resumen' && S.view === 'planeacion') S.month = defaultMonth(S.rc);
  // Planeación abre en el mes siguiente (planta sugerida con los platos del mes en curso)
  if (view === 'planeacion' && S.view !== 'planeacion') { const ms = months(S.country); S.month = ms[ms.length - 1]; }
  S.view = view;
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  render(); window.scrollTo(0, 0);
}
/** Selector único de país (barra lateral): filtra Resumen ejecutivo, Planeación y Simulador. */
function renderSbCountry() {
  const el = $('#sbCountry'); if (!el) return;
  el.style.display = S.view === 'config' ? 'none' : '';
  el.innerHTML = `<div class="sb-lbl">País</div>${Object.keys(COUNTRIES).map(k => `<button data-sbc="${k}" class="${S.country === k ? 'on' : ''}"><span class="flag">${FLAGS[k]}</span>${COUNTRIES[k]}</button>`).join('')}`;
  el.querySelectorAll('[data-sbc]').forEach(b => b.onclick = () => setCountry(b.dataset.sbc));
}
function setCountry(k) {
  S.country = S.rc = S.paisSel = k; S.city = ''; S.aCity = ''; S.kitchen = null;
  render();
}
function render() {
  destroyCharts();
  renderSbCountry();
  const mc = S.view === 'resumen' ? S.rc : S.view === 'planeacion' && S.planTab === 'planta' ? (S.country) : S.country;
  if (!S.month || !months(mc).includes(S.month)) S.month = defaultMonth(mc);
  if (S.city) { const ok = S.city.split('|').filter(x => cities(mc).includes(x)); S.city = ok.join('|'); }
  $('#viewTitle').textContent = TITLES[S.view];
  const sub = {
    resumen: () => `${COUNTRIES[S.rc]}${S.kitchen ? ' · ' + S.aCity + ' · ' + S.kitchen : S.aCity ? ' · ' + S.aCity : ''} · ${mlabel(S.month)}`,
    planeacion: () => S.planTab === 'sim' ? 'Escenarios de crecimiento: no modifican datos reales' : `${SW_NAMES[S.country]} · ${mlabel(S.month)} · ${modelFor((S.country) === 'ALL' ? 'MEX' : (S.country)).name}`,
    config: () => 'Supuestos del modelo y estado de las fuentes',
  };
  $('#viewSub').textContent = sub[S.view]();
  ({ resumen: viewResumen, planeacion: viewPlaneacion, config: viewConfig })[S.view]();
}

// ================================================================== Ordenar cualquier tabla al hacer clic en el título de la columna
const sortNum = t => {
  const m = String(t).replace(/\u2212/g, '-').replace(/\s/g, ' ').match(/[-+]?\d[\d.]*(?:,\d+)?/);
  if (!m) return null;
  const v = parseFloat(m[0].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return isNaN(v) ? null : v;
};
const cellKey = td => { const inp = td.querySelector('input,select'); const t = inp ? inp.value : td.textContent.trim(); return /^(—|-|n\/a)?$/i.test(t) ? { e: true } : { t, n: sortNum(t) }; };
function enhanceTable(tb) {
  if (tb.dataset.sortable || tb.closest('.no-sort')) return;
  const th = tb.tHead; if (!th || th.rows.length !== 1 || !tb.tBodies.length) return;
  const ths = [...th.rows[0].cells]; if (ths.some(c => c.colSpan > 1)) return;
  tb.dataset.sortable = '1';
  ths.forEach((h, i) => {
    h.classList.add('sortable'); h.title = 'Clic para ordenar';
    h.addEventListener('click', () => {
      const dir = h.classList.contains('asc') ? -1 : 1;
      ths.forEach(x => x.classList.remove('asc', 'desc')); h.classList.add(dir === 1 ? 'asc' : 'desc');
      const body = tb.tBodies[0];
      const rows = [...body.rows].filter(r => r.cells.length === ths.length && ![...r.cells].some(c => c.colSpan > 1));
      const keys = new Map(rows.map(r => [r, cellKey(r.cells[i])]));
      const nonEmpty = rows.filter(r => !keys.get(r).e), empty = rows.filter(r => keys.get(r).e);
      const numeric = nonEmpty.length > 0 && nonEmpty.every(r => keys.get(r).n != null);
      nonEmpty.sort((a, b) => { const x = keys.get(a), y = keys.get(b); return dir * (numeric ? x.n - y.n : x.t.localeCompare(y.t, 'es', { numeric: true })); });
      [...nonEmpty, ...empty].forEach(r => body.appendChild(r));
    });
  });
}
let _enh = 0;
const enhanceAll = () => { _enh = 0; document.querySelectorAll('#content table').forEach(enhanceTable); };
new MutationObserver(() => { if (!_enh) _enh = requestAnimationFrame(enhanceAll); }).observe(document.getElementById('content'), { childList: true, subtree: true });

async function loadData() {
  // 1) API en vivo (Redshift: ventas, IF, horas, Avatar; + autorizada de People); 2) respaldo estático si la API falla o no está configurada
  let ultimo;
  for (let i = 0; i < 2; i++) {          // un reintento: la primera llamada tras un despliegue puede fallar en frío
    try {
      const r = await fetch('/api/data');
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detalle || `HTTP ${r.status}`);
      return await r.json();
    } catch (e) { ultimo = e; if (i === 0) await new Promise(res => setTimeout(res, 2500)); }
  }
  try { throw ultimo;
  } catch (e) {
    console.warn('API no disponible, uso data.json:', e.message);
    const d = await (await fetch('data.json')).json();
    d.meta.origen = 'estatico'; d.meta.error_api = e.message;
    return d;
  }
}
loadData().then(d => {
  D = d; K = Object.fromEntries(d.kitchens.map(k => [k.id, k]));
  IDX = new Map(d.rows.map(r => [r.k + '|' + r.m, r]));
  calibrate();
  S.month = defaultMonth('ALL');
  const live = d.meta.origen === 'redshift';
  $('#sideFoot').innerHTML = `<span style="color:${live ? '#5DD39E' : '#F1C40F'}">●</span> ${live ? 'En vivo · Redshift' : `Respaldo estático<span title="${esc(d.meta.error_api || '')}" style="cursor:help"> ⓘ</span>`}<br>${!live && d.meta.error_api ? `<span style="opacity:.7">Motivo: ${esc(String(d.meta.error_api).slice(0, 90))}</span><br>` : ''}Ventas hasta ${d.meta.corte_ventas}<br>Actualizado ${String(d.meta.generado).replace('T', ' ')} UTC<br>Planta activa: Avatar · Autorizada: People/Avatar`;
  if (!live) d.quality.unshift({ nivel: 'alta', pais: 'TODOS', msg: `La API no respondió (${d.meta.error_api || 'sin detalle'}); se muestran los datos estáticos del ${d.meta.corte_ventas}.` });
  document.querySelectorAll('#nav a').forEach(a => a.onclick = () => { if (a.dataset.sub) { if (a.dataset.view === 'planeacion') S.planTab = a.dataset.sub; else S.cfgTab = a.dataset.sub; } go(a.dataset.view); });
  render();
}).catch(e => { $('#content').innerHTML = `<div class="card">No se pudieron cargar los datos: ${esc(e.message)}</div>`; });

// Menú lateral: ocultar / mostrar (se recuerda la última elección en este navegador)
(function () {
  const btn = document.getElementById('sbToggle'); if (!btn) return;
  try { if (localStorage.getItem('sb-hidden') === '1') document.body.classList.add('sb-hidden'); } catch (e) { /* sin almacenamiento */ }
  btn.onclick = () => {
    const h = document.body.classList.toggle('sb-hidden');
    try { localStorage.setItem('sb-hidden', h ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
    setTimeout(() => window.dispatchEvent(new Event('resize')), 260);   // redibuja las gráficas al nuevo ancho
  };
})();
