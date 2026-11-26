/* Planta Operativa · Foodology — aplicativo estático (datos en data.json) */
'use strict';

const COUNTRIES = { MEX: 'México', COL: 'Colombia', PER: 'Perú' };
const C = { aut: '#1A5FA8', act: '#0F9ED5', req: '#C76A1A', vol: '#7A5BB5',
  def: '#C0392B', ok: '#2E8B57', exc: '#B7860B', pend: '#9AA3AE', grid: '#EEF1F5', ink2: '#5B6676' };
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

let D = null;                 // data.json
let K = {};                   // kitchens by id
const S = {                   // estado de la UI
  view: 'resumen', country: 'MEX', month: null, city: '', kitchen: null,
  params: { tolerancia: 0, modelo: {}, sinCP: true },
  sim: { growth: 8, scenario: 'base', months: 1, perK: {}, model: null, actOverride: {} },
};
const charts = [];

// ------------------------------------------------------------------ utils
const $ = (s, el = document) => el.querySelector(s);
const fmt = (v, d = 0) => (v == null || isNaN(v)) ? '—' : Number(v).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });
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
function requerido(platosMes, model) {
  if (platosMes == null || !model) return null;
  const y = model.slope * platosMes + model.intercept;
  return roundHalfUp(y);
}
/** Enriquecer una fila (cocina-mes) con métricas calculadas. */
function calc(r, model) {
  const k = K[r.k] || {};
  const o = Object.assign({}, r);
  o.name = k.name; o.type = k.type; o.city = k.city;
  o.isCP = k.type === 'PRODUCTION_CENTER';
  o.isPF = k.area === 'PUNTO FÍSICO';
  o.platosEq = r.platos == null ? null : (r.parcial ? r.platos / r.dias_trans * r.dias_mes : r.platos);
  o.req = (o.isCP || o.isPF) ? null : requerido(o.platosEq, model || modelFor(r.c));
  o.act = r.act ?? null; o.aut = r.aut ?? null;
  o.gapAct = (o.act != null && o.req != null) ? o.act - o.req : null;
  o.gapAut = (o.aut != null && o.req != null) ? o.aut - o.req : null;
  o.gapActAut = (o.act != null && o.aut != null) ? o.act - o.aut : null;
  o.cob = (o.act != null && o.aut) ? o.act / o.aut : null;
  o.util = (o.req != null && o.act) ? o.req / o.act : null;
  o.prodMes = (o.platosEq != null && o.act) ? o.platosEq / o.act : null;
  o.prodDia = (r.platos != null && r.dias && o.act) ? r.platos / r.dias / o.act : null;
  o.ifv = r.if_ord ? 1 - r.if_quejas / r.if_ord : null;
  const tol = S.params.tolerancia;
  o.estado = (o.gapAct == null) ? 'pendiente' : (o.gapAct < -tol ? 'deficit' : (o.gapAct > tol ? 'exceso' : 'adecuada'));
  return o;
}
function rowsFor(country, month, city) {
  return D.rows.filter(r => r.c === country && r.m === month && (!city || r.city === city))
    .map(r => calc(r)).filter(r => !(S.params.sinCP && r.isCP && r.platos == null && r.act == null && r.aut == null));
}
function kitchenRows(o) { return o.filter(r => !r.isCP && !r.isPF); }
function aggregate(rows) {
  const kit = kitchenRows(rows);
  const withAll = kit.filter(r => r.act != null && r.req != null);
  const a = {
    aut: sumN(rows, r => r.aut), act: sumN(rows, r => r.act),
    req: sumN(kit, r => r.req), platos: sumN(kit, r => r.platos), platosEq: sumN(kit, r => r.platosEq),
    pedidos: sumN(kit, r => r.pedidos), vac: sumN(rows, r => r.vac), retiros: sumN(rows, r => r.retiros),
    cocinas: kit.filter(r => r.platos).length,
    ifOrd: sum(kit, r => r.if_ord), ifQ: sum(kit, r => r.if_quejas),
    extras: sumN(rows, r => r.extras), extrasFalta: sumN(rows, r => r.extras_falta), horas: sumN(rows, r => r.horas),
    nDef: withAll.filter(r => r.estado === 'deficit').length, nOk: withAll.filter(r => r.estado === 'adecuada').length,
    nExc: withAll.filter(r => r.estado === 'exceso').length, nPend: kit.filter(r => r.estado === 'pendiente' && r.platos).length,
    nEval: withAll.length,
  };
  // brechas solo sobre cocinas con ambos datos (no mezclar faltantes con cero)
  a.actK = sumN(withAll, r => r.act); a.reqK = sumN(withAll, r => r.req);
  a.gapAct = withAll.length ? a.actK - a.reqK : null;
  const withAut = kit.filter(r => r.aut != null && r.req != null);
  a.gapAut = withAut.length ? sumN(withAut, r => r.aut) - sumN(withAut, r => r.req) : null;
  a.cob = (a.act != null && a.aut) ? a.act / a.aut : null;
  const kp = kit.filter(r => r.act && r.platosEq);
  a.prod = kp.length ? sum(kp, r => r.platosEq) / sum(kp, r => r.act) : null;              // ratio de totales
  a.prodAvg = kp.length ? sum(kp, r => r.prodMes) / kp.length : null;                       // promedio de ratios
  const kd = kit.filter(r => r.prodDia != null);
  a.prodDia = kd.length ? sum(kd, r => r.platos) / sum(kd, r => r.dias * r.act) : null;
  a.ifv = a.ifOrd ? 1 - a.ifQ / a.ifOrd : null;
  a.avgPlatos = a.cocinas ? a.platosEq / a.cocinas : null;
  return a;
}
function months(country) { return [...new Set(D.rows.filter(r => !country || r.c === country).map(r => r.m))].sort(); }
function defaultMonth(country) {
  const ms = months(country).filter(m => D.rows.some(r => r.c === country && r.m === m && r.act != null));
  return ms.length ? ms[ms.length - 1] : months(country).slice(-1)[0];
}
function cities(country) { return [...new Set(D.kitchens.filter(k => k.country === country).map(k => k.city))].sort(); }
const isPartial = (country, m) => D.rows.some(r => r.c === country && r.m === m && r.parcial);

// ------------------------------------------------------------------ filtros
function renderFilters(opts) {
  const f = $('#filters'); let h = '';
  if (opts.country) h += `<div class="f"><label>País</label><select id="fCountry">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${S.country === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
  if (opts.month) {
    const ms = months(S.country).slice().reverse();
    h += `<div class="f"><label>Mes</label><select id="fMonth">${ms.map(m => `<option value="${m}" ${S.month === m ? 'selected' : ''}>${mlabel(m)}${isPartial(S.country, m) ? ' (parcial)' : ''}</option>`).join('')}</select></div>`;
  }
  if (opts.city) h += `<div class="f"><label>Ciudad</label><select id="fCity"><option value="">Todas</option>${cities(S.country).map(c => `<option ${S.city === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`;
  if (opts.kitchen) {
    const ks = D.kitchens.filter(k => k.country === S.country && (!S.city || k.city === S.city) && D.rows.some(r => r.k === k.id)).sort((a, b) => a.id.localeCompare(b.id));
    if (!ks.find(k => k.id === S.kitchen)) S.kitchen = ks[0]?.id;
    h += `<div class="f"><label>Cocina</label><select id="fKitchen">${ks.map(k => `<option value="${esc(k.id)}" ${S.kitchen === k.id ? 'selected' : ''}>${esc(k.id)}</option>`).join('')}</select></div>`;
  }
  f.innerHTML = h;
  $('#fCountry')?.addEventListener('change', e => { S.country = e.target.value; S.city = ''; S.month = defaultMonth(S.country); S.kitchen = null; render(); });
  $('#fMonth')?.addEventListener('change', e => { S.month = e.target.value; render(); });
  $('#fCity')?.addEventListener('change', e => { S.city = e.target.value; S.kitchen = null; render(); });
  $('#fKitchen')?.addEventListener('change', e => { S.kitchen = e.target.value; render(); });
}

// ------------------------------------------------------------------ componentes
function kpi(label, value, detail = '', color = null) {
  return `<div class="kpi ${color ? 'bar' : ''}" style="${color ? `--c:${color}` : ''}"><div class="l">${label}</div><div class="v">${value}</div><div class="d">${detail}</div></div>`;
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

// ------------------------------------------------------------------ vista: resumen
function viewResumen() {
  renderFilters({ country: true, month: true, city: true });
  const m = S.month, c = S.country;
  const rows = rowsFor(c, m, S.city), prev = rowsFor(c, prevMonth(m), S.city);
  const a = aggregate(rows), p = aggregate(prev);
  const partial = isPartial(c, m);
  const kit = kitchenRows(rows);
  const def = kit.filter(r => r.gapAct != null && r.gapAct < 0).sort((x, y) => x.gapAct - y.gapAct);
  const exc = kit.filter(r => r.gapAct != null && r.gapAct > 0).sort((x, y) => y.gapAct - x.gapAct);
  const model = modelFor(c);

  // comparativo 3 países (sin mezclar: cada uno su propio mes más reciente con planta)
  const comp = Object.keys(COUNTRIES).map(cc => { const mm = cc === c ? m : defaultMonth(cc); return { cc, mm, a: aggregate(rowsFor(cc, mm, '')) }; });

  $('#content').innerHTML = `
  ${partial ? `<div class="warn">Mes en curso con datos hasta el ${D.meta.corte_ventas}. Los platos se proyectan a mes completo (run-rate) para calcular el requerimiento; la variación frente al mes anterior usa la proyección.</div>` : ''}
  <div class="section-title">Personal</div>
  <div class="grid g4">
    ${kpi('Planta autorizada', fmt(a.aut), `${c === 'MEX' ? 'People (corte semanal)' : 'Avatar (vigente)'} · incluye CP y puntos físicos`, C.aut)}
    ${kpi('Planta activa', fmt(a.act), a.act == null ? 'Sin reporte de People para el mes' : deltaTxt(a.act, p.act), C.act)}
    ${kpi('Personal requerido', fmt(a.req), `${model.name.split('–')[0].trim()} · solo cocinas de delivery`, C.req)}
    ${kpi('Cobertura de planta', pct(a.cob), 'Activa / autorizada')}
  </div>
  <div class="grid g4">
    ${kpi('Brecha activa − requerida', `<span class="${a.gapAct < 0 ? 'neg' : 'pos'}">${sgn(a.gapAct)}</span>`, `${a.nEval} cocinas con ambos datos`)}
    ${kpi('Brecha autorizada − requerida', `<span class="${a.gapAut < 0 ? 'neg' : 'pos'}">${sgn(a.gapAut)}</span>`, 'Cocinas con autorizada')}
    ${kpi('Vacantes pendientes', fmt(a.vac), c === 'MEX' ? 'Netas (People)' : 'No reportadas por People')}
    ${kpi('Retiros del mes', fmt(a.retiros), c === 'MEX' ? 'Bitácora People' : 'Informe de rotación')}
  </div>
  <div class="section-title">Operación</div>
  <div class="grid g5">
    ${kpi('Platos terminados', fmt(a.platos), partial ? `Proyección mes: ${fmt(a.platosEq)}` : deltaTxt(a.platosEq, p.platosEq), C.vol)}
    ${kpi('Pedidos', fmt(a.pedidos), partial ? '' : deltaTxt(a.pedidos, p.pedidos))}
    ${kpi('Promedio platos / cocina', fmt(a.avgPlatos), `${a.cocinas} cocinas con venta`)}
    ${kpi('Platos por persona (mes)', fmt(a.prod), `Promedio de ratios: ${fmt(a.prodAvg)}`)}
    ${kpi('Platos por persona / día', fmt(a.prodDia, 1), 'Sobre días con venta')}
  </div>
  <div class="section-title">Eficiencia</div>
  <div class="grid g2">
    <div class="card"><h3>Distribución de cocinas según estado de planta <span class="hint">activa vs requerida · tolerancia ±${S.params.tolerancia}</span></h3>${statusStack(a)}
      <div class="note" style="margin-top:8px">IF del periodo: <b>${pct(a.ifv, 2)}</b> · Horas extra por falta de personal: <b>${fmt(a.extrasFalta)}</b> de ${fmt(a.extras)} horas extra.</div></div>
    <div class="card"><h3>Comparativo de países <span class="hint">cada país en su último mes con planta</span></h3>
      <div class="tbl-wrap"><table><thead><tr><th>País</th><th>Mes</th><th>Autorizada</th><th>Activa</th><th>Requerida</th><th>Brecha act−req</th><th>Platos/pers.</th><th>IF</th></tr></thead>
      <tbody>${comp.map(x => `<tr><td>${COUNTRIES[x.cc]}</td><td>${mlabel(x.mm)}</td><td>${fmt(x.a.aut)}</td><td>${fmt(x.a.act)}</td><td>${fmt(x.a.req)}</td><td class="${x.a.gapAct < 0 ? 'neg' : 'pos'}">${sgn(x.a.gapAct)}</td><td>${fmt(x.a.prod)}</td><td>${pct(x.a.ifv, 2)}</td></tr>`).join('')}</tbody></table></div>
      <div class="note">Los indicadores se calculan por país; la tabla solo los pone lado a lado.</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Planta autorizada vs activa vs requerida por ciudad</h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Requerida']])}<div class="chart-box"><canvas id="chCity"></canvas></div></div>
    <div class="card"><h3>Evolución mensual de personal</h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Requerida', 1]])}<div class="chart-box"><canvas id="chEvo"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Volumen mensual de platos <span class="hint">mes parcial proyectado</span></h3><div class="chart-box sm"><canvas id="chVol"></canvas></div></div>
    <div class="card"><h3>Productividad: platos por persona activa (mes)</h3><div class="chart-box sm"><canvas id="chProd"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Cocinas con mayor déficit <span class="hint">activa − requerida</span></h3>${rankBars(def, 'gapAct', C.def)}</div>
    <div class="card"><h3>Cocinas con mayor exceso <span class="hint">activa − requerida</span></h3>${rankBars(exc, 'gapAct', C.exc)}</div>
  </div>`;

  // por ciudad
  const byCity = {};
  rows.forEach(r => { const x = byCity[r.city] = byCity[r.city] || { aut: 0, act: 0, req: 0 }; x.aut += r.aut || 0; x.act += r.act || 0; x.req += r.req || 0; });
  const cl = Object.keys(byCity).sort((x, y) => byCity[y].act - byCity[x].act);
  mkChart($('#chCity'), { type: 'bar', data: { labels: cl, datasets: [
    { label: 'Autorizada', data: cl.map(x => byCity[x].aut), backgroundColor: C.aut, borderRadius: 4, maxBarThickness: 18 },
    { label: 'Activa', data: cl.map(x => byCity[x].act), backgroundColor: C.act, borderRadius: 4, maxBarThickness: 18 },
    { label: 'Requerida', data: cl.map(x => byCity[x].req), backgroundColor: C.req, borderRadius: 4, maxBarThickness: 18 }] },
    options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: true } } } });
  // evolución
  const ms = months(c);
  const ev = ms.map(mm => aggregate(rowsFor(c, mm, S.city)));
  mkChart($('#chEvo'), { type: 'line', data: { labels: ms.map(mlabel), datasets: [
    { label: 'Autorizada', data: ev.map(x => x.aut), borderColor: C.aut, backgroundColor: C.aut, borderWidth: 2, pointRadius: 2, spanGaps: false },
    { label: 'Activa', data: ev.map(x => x.act), borderColor: C.act, backgroundColor: C.act, borderWidth: 2, pointRadius: 2 },
    { label: 'Requerida', data: ev.map(x => x.req), borderColor: C.req, backgroundColor: C.req, borderWidth: 2, borderDash: [5, 4], pointRadius: 2 }] },
    options: { scales: { x: { grid: { display: false } }, y: {} } } });
  mkChart($('#chVol'), { type: 'bar', data: { labels: ms.map(mlabel), datasets: [
    { label: 'Platos', data: ev.map(x => x.platosEq), backgroundColor: ms.map(mm => isPartial(c, mm) ? 'rgba(122,91,181,.45)' : C.vol), borderRadius: 4, maxBarThickness: 26 }] },
    options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: true } } } });
  mkChart($('#chProd'), { type: 'line', data: { labels: ms.map(mlabel), datasets: [
    { label: 'Platos/persona', data: ev.map(x => x.prod), borderColor: C.vol, backgroundColor: C.vol, borderWidth: 2, pointRadius: 3 }] },
    options: { scales: { x: { grid: { display: false } }, y: {} } } });
}

// ------------------------------------------------------------------ vista: país
const TBL_COLS = [
  ['k', 'Cocina', r => `<b>${esc(r.k)}</b>`], ['city', 'Ciudad'],
  ['aut', 'Autorizada'], ['act', 'Activa'], ['req', 'Requerida'],
  ['gapAct', 'Act − Req', r => `<span class="${r.gapAct < 0 ? 'neg' : r.gapAct > 0 ? '' : 'pos'}">${sgn(r.gapAct)}</span>`],
  ['gapAut', 'Aut − Req', r => sgn(r.gapAut)], ['cob', 'Cobertura', r => pct(r.cob, 0)], ['util', 'Utilización', r => pct(r.util, 0)],
  ['vac', 'Vacantes'], ['retiros', 'Retiros'], ['platos', 'Platos'], ['pedidos', 'Pedidos'],
  ['prodMes', 'Platos/pers.', r => fmt(r.prodMes)], ['prodDia', 'Pl/pers/día', r => fmt(r.prodDia, 1)],
  ['ifv', 'IF', r => pct(r.ifv, 2)], ['extras_falta', 'HE falta pers.'], ['estado', 'Estado', r => chip(r.estado)],
];
let sortKey = 'gapAct', sortDir = 1;
function table(rows, id, cols = TBL_COLS, clickable = true, keepOrder = false) {
  const sorted = keepOrder ? rows : rows.slice().sort((a, b) => { const x = a[sortKey], y = b[sortKey]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
  return `<div class="tbl-wrap"><table id="${id}"><thead><tr>${cols.map(c => `<th data-k="${c[0]}" class="${['k', 'city', 'estado'].includes(c[0]) ? 'l' : ''}">${c[1]}${sortKey === c[0] ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
  <tbody>${sorted.map(r => `<tr class="${clickable ? 'click' : ''}" data-k="${esc(r.k)}">${cols.map(c => `<td class="${['k', 'city', 'estado'].includes(c[0]) ? 'l' : ''}">${c[2] ? c[2](r) : (typeof r[c[0]] === 'number' ? fmt(r[c[0]]) : (r[c[0]] ?? '<span class="na">—</span>'))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function bindTable(id, rerender) {
  document.querySelectorAll(`#${id} th`).forEach(th => th.onclick = () => { const k = th.dataset.k; if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = 1; } rerender(); });
  document.querySelectorAll(`#${id} tr.click`).forEach(tr => tr.onclick = () => { S.kitchen = tr.dataset.k; go('cocina'); });
}
let paisTab = 'planta';
function viewPais() {
  renderFilters({ month: true, city: true });
  const c = S.country, m = S.month;
  const rows = rowsFor(c, m, S.city), a = aggregate(rows), p = aggregate(rowsFor(c, prevMonth(m), S.city));
  const kit = kitchenRows(rows);
  $('#content').innerHTML = `
  ${isPartial(c, m) ? `<div class="warn">Mes parcial (datos hasta ${D.meta.corte_ventas}). Requerimiento y productividad mensual usan platos proyectados a mes completo.</div>` : ''}
  <div class="grid g6">
    ${kpi('Autorizada', fmt(a.aut), '', C.aut)}${kpi('Activa', fmt(a.act), deltaTxt(a.act, p.act), C.act)}${kpi('Requerida', fmt(a.req), '', C.req)}
    ${kpi('Act − Req', `<span class="${a.gapAct < 0 ? 'neg' : 'pos'}">${sgn(a.gapAct)}</span>`, `${a.nDef} en déficit · ${a.nExc} en exceso`)}
    ${kpi('Platos', fmt(a.platosEq), isPartial(c, m) ? 'proyectado' : deltaTxt(a.platosEq, p.platosEq), C.vol)}
    ${kpi('IF', pct(a.ifv, 2), `${fmt(a.ifQ)} quejas / ${fmt(a.ifOrd)} órdenes`)}
  </div>
  <div class="card">
    <div class="tabs">${[['planta', 'Planta y requerimiento'], ['volumen', 'Volumen'], ['productividad', 'Productividad'], ['relaciones', 'Relaciones']].map(([k, t]) => `<a data-t="${k}" class="${paisTab === k ? 'on' : ''}">${t}</a>`).join('')}</div>
    <div id="tabBody"></div>
  </div>`;
  document.querySelectorAll('.tabs a').forEach(t => t.onclick = () => { paisTab = t.dataset.t; viewPais(); });
  const body = $('#tabBody');

  if (paisTab === 'planta') {
    body.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><div class="note">Clic en una cocina para ver su ficha. Clic en un encabezado para ordenar. Faltantes se muestran como “—”, nunca como cero.</div>
      <button class="ghost" id="dl">Descargar CSV</button></div>${table(rows, 'tPais')}`;
    bindTable('tPais', viewPais);
    $('#dl').onclick = () => downloadCSV(`planta_${c}_${m}.csv`, rows, [['c', 'pais'], ['m', 'mes'], ['k', 'kitchen_id'], ['city', 'ciudad'], ['aut', 'autorizada'], ['act', 'activa'], ['req', 'requerida'], ['gapAct', 'brecha_act_req'], ['gapAut', 'brecha_aut_req'], [r => r.cob?.toFixed(3), 'cobertura'], ['vac', 'vacantes'], ['retiros', 'retiros'], ['platos', 'platos'], [r => r.platosEq?.toFixed(0), 'platos_proyectados'], ['pedidos', 'pedidos'], [r => r.prodMes?.toFixed(1), 'platos_persona_mes'], [r => r.prodDia?.toFixed(2), 'platos_persona_dia'], [r => r.ifv?.toFixed(4), 'if'], ['extras_falta', 'horas_extra_falta_personal'], ['estado', 'estado']]);
  }
  if (paisTab === 'volumen') {
    const ch = D.canal.filter(x => x.c === c && x.m === m).sort((x, y) => y.platos - x.platos);
    const tot = sum(ch, x => x.platos);
    const mk = D.marca.filter(x => x.c === c && x.m === m).sort((x, y) => y.pedidos - x.pedidos).slice(0, 12);
    const totP = sum(D.marca.filter(x => x.c === c && x.m === m), x => x.pedidos);
    const byCity = {}; kit.forEach(r => byCity[r.city] = (byCity[r.city] || 0) + (r.platos || 0));
    body.innerHTML = `<div class="grid g2">
      <div><h3 style="font-size:12px">Platos por cocina (${mlabel(m)})</h3><div class="chart-box lg"><canvas id="chK"></canvas></div></div>
      <div><h3 style="font-size:12px">Evolución mensual · platos y pedidos</h3>${legend([[C.vol, 'Platos'], [C.blue || '#156082', 'Pedidos']])}<div class="chart-box"><canvas id="chM"></canvas></div>
        <div class="grid g2" style="margin-top:10px">
          <div><h3 style="font-size:12px">Por ciudad</h3><div class="bars-h">${Object.entries(byCity).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<div class="row"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${v / Math.max(...Object.values(byCity)) * 100}%;background:${C.vol}"></div></div><b style="text-align:right">${pct(v / sum(Object.values(byCity), x => x), 0)}</b></div>`).join('')}</div></div>
          <div><h3 style="font-size:12px">Por canal</h3><div class="bars-h">${ch.map(x => `<div class="row"><span>${esc(x.canal)}</span><div class="track"><div class="fill" style="width:${x.platos / ch[0].platos * 100}%;background:${C.aut}"></div></div><b style="text-align:right">${pct(x.platos / tot, 0)}</b></div>`).join('')}</div></div>
        </div></div></div>
      <h3 style="font-size:12px;margin-top:12px">Top marcas por pedidos</h3>
      <div class="bars-h">${mk.map(x => `<div class="row"><span title="${esc(x.marca)}">${esc(x.marca)}</span><div class="track"><div class="fill" style="width:${x.pedidos / mk[0].pedidos * 100}%;background:${C.act}"></div></div><b style="text-align:right">${pct(x.pedidos / totP, 0)}</b></div>`).join('')}</div>`;
    const kk = kit.filter(r => r.platos).sort((x, y) => y.platos - x.platos);
    mkChart($('#chK'), { type: 'bar', data: { labels: kk.map(r => r.k), datasets: [{ label: 'Platos', data: kk.map(r => r.platos), backgroundColor: C.vol, borderRadius: 4, maxBarThickness: 12 }] },
      options: { indexAxis: 'y', scales: { x: { beginAtZero: true }, y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 9.5 } } } } } });
    const ms = months(c); const ev = ms.map(mm => aggregate(rowsFor(c, mm, S.city)));
    mkChart($('#chM'), { type: 'line', data: { labels: ms.map(mlabel), datasets: [
      { label: 'Platos', data: ev.map(x => x.platosEq), borderColor: C.vol, backgroundColor: C.vol, borderWidth: 2, pointRadius: 2 },
      { label: 'Pedidos', data: ev.map(x => x.pedidos == null ? null : (isPartial(c, ms[ev.indexOf(x)]) ? x.pedidos / (D.rows.find(r => r.c === c && r.m === ms[ev.indexOf(x)])?.dias_trans) * (D.rows.find(r => r.c === c && r.m === ms[ev.indexOf(x)])?.dias_mes) : x.pedidos)), borderColor: '#156082', backgroundColor: '#156082', borderWidth: 2, pointRadius: 2 }] },
      options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: true } } } });
  }
  if (paisTab === 'productividad') {
    const kp = kit.filter(r => r.prodMes != null).sort((x, y) => y.prodMes - x.prodMes);
    const pr = rowsFor(c, prevMonth(m), S.city); const pm = Object.fromEntries(pr.map(r => [r.k, r]));
    body.innerHTML = `<div class="note" style="margin-bottom:8px"><b>Ratio de totales</b> (Σ platos / Σ activos): ${fmt(a.prod)} platos/persona/mes · <b>Promedio de ratios por cocina</b>: ${fmt(a.prodAvg)} · <b>Diario</b> (Σ platos / Σ días con venta × activos): ${fmt(a.prodDia, 1)}. Los dos primeros no son intercambiables: el promedio de ratios da el mismo peso a una cocina pequeña que a una grande.</div>
      <div class="grid g2"><div><div class="chart-box lg"><canvas id="chP"></canvas></div></div>
      <div>${table(kp.map(r => Object.assign({}, r, { prodPrev: pm[r.k]?.prodMes, prodVar: pm[r.k]?.prodMes ? r.prodMes / pm[r.k].prodMes - 1 : null })), 'tProd',
        [['k', 'Cocina', r => `<b>${esc(r.k)}</b>`], ['act', 'Activa'], ['platosEq', 'Platos (mes)', r => fmt(r.platosEq)], ['prodMes', 'Pl/pers. mes', r => fmt(r.prodMes)], ['prodDia', 'Pl/pers. día', r => fmt(r.prodDia, 1)], ['prodVar', 'Var. mes ant.', r => r.prodVar == null ? '—' : `<span class="${r.prodVar < 0 ? 'neg' : 'pos'}">${sgn(r.prodVar * 100, 1)} %</span>`]])}</div></div>`;
    bindTable('tProd', viewPais);
    mkChart($('#chP'), { type: 'bar', data: { labels: kp.map(r => r.k), datasets: [{ label: 'Platos/persona', data: kp.map(r => r.prodMes), backgroundColor: C.vol, borderRadius: 4, maxBarThickness: 12 }] },
      options: { indexAxis: 'y', scales: { x: { beginAtZero: true }, y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 9.5 } } } } } });
  }
  if (paisTab === 'relaciones') {
    // panel: todas las cocinas-mes del país con datos
    const panel = D.rows.filter(r => r.c === c).map(r => calc(r)).filter(r => !r.isCP && r.gapAct != null && r.ifv != null && r.ifv < 0.999 && r.if_ord > 300 && !r.parcial);
    const corr = (xs, ys) => { const n = xs.length; if (n < 8) return null; const mx = sum(xs, x => x) / n, my = sum(ys, y => y) / n; let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) ** 2; sy += (ys[i] - my) ** 2; } return sxy / Math.sqrt(sx * sy); };
    const r1 = corr(panel.map(r => r.gapAct / r.req), panel.map(r => r.ifv));
    const pe = panel.filter(r => r.extras_falta != null && r.horas);
    const r2 = corr(pe.map(r => r.gapAct / r.req), pe.map(r => r.extras_falta / r.horas));
    const grp = e => panel.filter(r => r.estado === e);
    const ifG = e => { const g = grp(e); return g.length ? 1 - sum(g, r => r.if_quejas) / sum(g, r => r.if_ord) : null; };
    const intr = v => v == null ? 'datos insuficientes' : Math.abs(v) < 0.1 ? 'sin asociación apreciable' : Math.abs(v) < 0.3 ? 'asociación débil' : Math.abs(v) < 0.5 ? 'asociación moderada' : 'asociación fuerte';
    body.innerHTML = `<div class="grid g3">
      ${kpi('Correlación brecha % ↔ IF', r1 == null ? '—' : fmt(r1, 2), `${intr(r1)} · n=${panel.length} cocina-mes`)}
      ${kpi('Correlación brecha % ↔ % horas extra por falta de personal', r2 == null ? '—' : fmt(r2, 2), `${intr(r2)} · n=${pe.length}`)}
      ${kpi('IF por estado de planta', `${pct(ifG('deficit'), 2)} / ${pct(ifG('adecuada'), 2)} / ${pct(ifG('exceso'), 2)}`, 'déficit / adecuada / exceso')}
    </div>
    <div class="grid g2" style="margin-top:12px">
      <div><h3 style="font-size:12px">Brecha de personal (% del requerido) vs IF · cada punto = cocina-mes</h3><div class="chart-box lg"><canvas id="chS1"></canvas></div></div>
      <div><h3 style="font-size:12px">Brecha de personal vs % de horas extra por falta de personal</h3><div class="chart-box lg"><canvas id="chS2"></canvas></div></div>
    </div>
    <div class="note" style="margin-top:8px">Correlación de Pearson sobre meses completos con más de 300 órdenes; se excluyen cocinas con IF de 100 % (sin reseñas, p. ej. canales POS). Una asociación no prueba causalidad: el volumen, la mezcla de marcas, la antigüedad del equipo o la rotación pueden explicar ambos indicadores a la vez.</div>`;
    const sc = (el, pts, ylab, yfmt) => mkChart(el, { type: 'scatter', data: { datasets: [{ data: pts, backgroundColor: pts.map(p => p.x < 0 ? 'rgba(192,57,43,.55)' : p.x > 0 ? 'rgba(183,134,11,.55)' : 'rgba(46,139,87,.6)'), pointRadius: 4, pointHoverRadius: 6 }] },
      options: { interaction: { mode: 'nearest', intersect: true }, plugins: { tooltip: { callbacks: { label: ctx => `${ctx.raw.k} ${mlabel(ctx.raw.m)} · brecha ${fmt(ctx.raw.x, 0)} % · ${ylab} ${yfmt(ctx.raw.y)}` } } },
        scales: { x: { title: { display: true, text: 'Brecha activa − requerida (% del requerido)' } }, y: { title: { display: true, text: ylab } } } } });
    sc($('#chS1'), panel.map(r => ({ x: r.gapAct / r.req * 100, y: r.ifv * 100, k: r.k, m: r.m })), 'IF %', v => fmt(v, 2) + ' %');
    sc($('#chS2'), pe.map(r => ({ x: r.gapAct / r.req * 100, y: r.extras_falta / r.horas * 100, k: r.k, m: r.m })), 'HE falta personal %', v => fmt(v, 2) + ' %');
  }
}

// ------------------------------------------------------------------ vista: cocina
function diagnostico(cur, prev, hist) {
  const out = [];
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
    if (cur.gapAct < 0) out.push(`La cocina opera con <b>${Math.abs(cur.gapAct)} persona(s) menos</b> de las requeridas por el modelo (${cur.act} activas vs ${cur.req} requeridas).`);
    else if (cur.gapAct > 0) out.push(`La planta activa supera el requerimiento en <b>${cur.gapAct} persona(s)</b> (${cur.act} vs ${cur.req}).`);
    else out.push(`La planta activa coincide con el requerimiento del modelo (${cur.req}).`);
    if (prev?.gapAct != null && prev.gapAct !== cur.gapAct) out.push(`La brecha frente al requerimiento pasó de ${sgn(prev.gapAct)} a ${sgn(cur.gapAct)}.`);
  } else out.push('No hay planta activa reportada para este mes, por lo que no se evalúa la brecha.');
  if (cur.gapAut != null && cur.gapAut < 0) out.push(`La planta autorizada (${cur.aut}) está por debajo del requerimiento: ajustar solo la contratación no cerraría la brecha; habría que revisar la autorización.`);
  if (cur.vac > 0) out.push(`Hay ${cur.vac} vacante(s) abierta(s) frente a la planta autorizada.`);
  if (cur.ifv != null && prev?.ifv != null) {
    const d = (cur.ifv - prev.ifv) * 100;
    if (Math.abs(d) >= 0.3) out.push(`El IF ${d > 0 ? 'mejoró' : 'empeoró'} ${fmt(Math.abs(d), 2)} p.p. (${pct(prev.ifv, 2)} → ${pct(cur.ifv, 2)})${cur.parcial ? '; los últimos días aún no tienen todas las reseñas' : ''}.`);
  }
  if (cur.extras_falta > 0 && cur.horas) out.push(`Se registraron ${fmt(cur.extras_falta)} horas extra justificadas por falta de personal (${pct(cur.extras_falta / cur.horas, 1)} de las horas trabajadas).`);
  // recomendación
  const last3 = hist.filter(h => h.gapAct != null).slice(-3);
  let rec = '';
  if (last3.length >= 2 && last3.every(h => h.gapAct < 0)) rec = 'El déficit se repite en los últimos meses: conviene evaluar una solicitud de personal o redistribución desde una cocina con exceso de la misma ciudad.';
  else if (last3.length >= 2 && last3.every(h => h.gapAct > 0)) rec = 'El exceso es persistente: evaluar redistribución hacia cocinas con déficit de la ciudad antes de cubrir nuevas vacantes.';
  else if (prev && cur.platosEq > prev.platosEq * 1.1 && cur.act != null && prev.act != null && cur.act <= prev.act) rec = 'El volumen crece sin aumento de planta: revisar si la capacidad actual es suficiente para sostener el volumen proyectado.';
  return `<ul>${out.map(x => `<li>${x}</li>`).join('')}</ul>${rec ? `<p style="margin:8px 0 0"><b>Recomendación:</b> ${rec}</p>` : ''}`;
}
function viewCocina() {
  renderFilters({ country: true, month: true, city: true, kitchen: true });
  const kid = S.kitchen; if (!kid) { $('#content').innerHTML = '<div class="card">Sin cocinas.</div>'; return; }
  const k = K[kid];
  const hist = D.rows.filter(r => r.k === kid).map(r => calc(r)).sort((a, b) => a.m.localeCompare(b.m));
  const cur = hist.find(h => h.m === S.month), prev = hist.find(h => h.m === prevMonth(S.month));
  const mk = D.marca_k.filter(x => x.k === kid && x.m === S.month).sort((a, b) => b.pedidos - a.pedidos);
  const totMk = sum(mk, x => x.pedidos);
  $('#viewSub').innerHTML = `${esc(k.name)} · ${COUNTRIES[k.country]} · ${esc(k.city)} · <span class="mono">${esc(kid)}</span> · ${k.type === 'PRODUCTION_CENTER' ? 'Centro de producción' : 'Cocina'} · ${k.status === 'ACTIVE' ? 'Activa' : 'Inactiva'} · ${mlabel(S.month)}`;
  const c = cur || {};
  $('#content').innerHTML = `
  <div class="grid g5">
    ${kpi('Planta autorizada', fmt(c.aut), c.aut_src ? `Fuente: ${c.aut_src}` : '', C.aut)}${kpi('Planta activa', fmt(c.act), deltaTxt(c.act, prev?.act), C.act)}
    ${kpi('Personal requerido', (c.isCP || c.isPF) ? 'n/a' : fmt(c.req), (c.isCP || c.isPF) ? 'El modelo aplica solo a cocinas de delivery' : `Platos mes: ${fmt(c.platosEq)}`, C.req)}
    ${kpi('Diferencia act − req', `<span class="${c.gapAct < 0 ? 'neg' : 'pos'}">${sgn(c.gapAct)}</span>`, c.estado ? chip(c.estado) : '')}
    ${kpi('Cobertura', pct(c.cob, 0), 'Activa / autorizada')}
  </div>
  <div class="grid g5">
    ${kpi('Platos terminados', fmt(c.platos), c.parcial ? `Parcial · proyección ${fmt(c.platosEq)}` : deltaTxt(c.platosEq, prev?.platosEq), C.vol)}
    ${kpi('Pedidos', fmt(c.pedidos), c.dias ? `${c.dias} días con venta` : '')}
    ${kpi('Platos por persona', fmt(c.prodMes), `${fmt(c.prodDia, 1)} por día`)}
    ${kpi('IF', pct(c.ifv, 2), c.if_quejas != null ? `${fmt(c.if_quejas)} quejas` : '')}
    ${kpi('On Time', '—', 'No requerido para el cálculo · ver Metodología')}
  </div>
  <div class="card"><h3>Diagnóstico automático <span class="hint">generado con los datos del periodo</span></h3><div class="diag">${diagnostico(cur, prev, hist.filter(h => h.m <= S.month))}</div></div>
  <div class="grid g2">
    <div class="card"><h3>Histórico de personal</h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Requerida', 1]])}<div class="chart-box"><canvas id="chH1"></canvas></div></div>
    <div class="card"><h3>Platos terminados por mes <span class="hint">barra clara = mes parcial proyectado</span></h3><div class="chart-box"><canvas id="chH2"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Productividad (platos por persona activa, mes)</h3><div class="chart-box sm"><canvas id="chH3"></canvas></div></div>
    <div class="card"><h3>Marcas del mes <span class="hint">por pedidos</span></h3><div class="bars-h">${mk.map(x => `<div class="row"><span title="${esc(x.marca)}">${esc(x.marca)}</span><div class="track"><div class="fill" style="width:${x.pedidos / (mk[0]?.pedidos || 1) * 100}%;background:${C.act}"></div></div><b style="text-align:right">${pct(x.pedidos / totMk, 0)}</b></div>`).join('') || '<div class="muted">Sin ventas</div>'}</div></div>
  </div>
  <div class="card"><h3>Detalle mensual <button class="ghost" id="dlK">Descargar CSV</button></h3>${table(hist.slice().reverse(), 'tK', [['m', 'Mes', r => `${mlabel(r.m)}${r.parcial ? '<span class="badge p">parcial</span>' : ''}`], ['aut', 'Autorizada'], ['act', 'Activa'], ['req', 'Requerida'], ['gapAct', 'Act − Req', r => sgn(r.gapAct)], ['vac', 'Vacantes'], ['retiros', 'Retiros'], ['platos', 'Platos'], ['pedidos', 'Pedidos'], ['prodMes', 'Pl/pers.', r => fmt(r.prodMes)], ['ifv', 'IF', r => pct(r.ifv, 2)], ['extras_falta', 'HE falta pers.'], ['estado', 'Estado', r => chip(r.estado)]], false, true)}</div>`;
  $('#dlK').onclick = () => downloadCSV(`cocina_${kid}.csv`, hist, [['m', 'mes'], ['aut', 'autorizada'], ['act', 'activa'], ['req', 'requerida'], ['gapAct', 'brecha'], ['vac', 'vacantes'], ['retiros', 'retiros'], ['platos', 'platos'], ['pedidos', 'pedidos'], [r => r.prodMes?.toFixed(1), 'platos_persona'], [r => r.ifv?.toFixed(4), 'if'], ['estado', 'estado']]);
  const lab = hist.map(h => mlabel(h.m));
  mkChart($('#chH1'), { type: 'line', data: { labels: lab, datasets: [
    { label: 'Autorizada', data: hist.map(h => h.aut), borderColor: C.aut, backgroundColor: C.aut, borderWidth: 2, pointRadius: 2, stepped: 'middle' },
    { label: 'Activa', data: hist.map(h => h.act), borderColor: C.act, backgroundColor: C.act, borderWidth: 2, pointRadius: 3 },
    { label: 'Requerida', data: hist.map(h => h.req), borderColor: C.req, backgroundColor: C.req, borderWidth: 2, borderDash: [5, 4], pointRadius: 2 }] },
    options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: false, ticks: { precision: 0 } } } } });
  mkChart($('#chH2'), { type: 'bar', data: { labels: lab, datasets: [{ label: 'Platos', data: hist.map(h => h.platosEq), backgroundColor: hist.map(h => h.parcial ? 'rgba(122,91,181,.45)' : C.vol), borderRadius: 4, maxBarThickness: 26 }] },
    options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: true } } } });
  mkChart($('#chH3'), { type: 'line', data: { labels: lab, datasets: [{ label: 'Platos/persona', data: hist.map(h => h.prodMes), borderColor: C.vol, backgroundColor: C.vol, borderWidth: 2, pointRadius: 3 }] },
    options: { scales: { x: { grid: { display: false } }, y: {} } } });
}

// ------------------------------------------------------------------ vista: simulador
const SCEN = { conservador: 0.03, base: 0.08, optimista: 0.15 };
function viewSimulador() {
  renderFilters({ country: true, month: true, city: true });
  const c = S.country, base = S.month, sim = S.sim;
  const model = sim.model ? D.models.models.find(m => m.id === sim.model) : modelFor(c);
  const target = addMonths(base, sim.months);
  const rows = kitchenRows(rowsFor(c, base, S.city)).filter(r => r.platos);
  const res = rows.map(r => {
    const g = sim.perK[r.k] != null ? sim.perK[r.k] / 100 : sim.growth / 100;
    const proj = r.platosEq * (1 + g);
    const req = requerido(proj, model);
    const act = sim.actOverride[r.k] != null ? sim.actOverride[r.k] : r.act;
    return { k: r.k, city: r.city, platosBase: r.platosEq, g, proj, reqBase: r.req, req, act, aut: r.aut,
      gap: act != null ? act - req : null, gapAut: r.aut != null ? r.aut - req : null, prod: act ? proj / act : null, prodBase: r.prodMes };
  });
  const T = f => sumN(res, f);
  const tAct = sumN(res.filter(r => r.act != null), r => r.act), tReqA = sumN(res.filter(r => r.act != null), r => r.req);
  $('#content').innerHTML = `
  <div class="warn">Los escenarios viven solo en esta sesión del navegador. No modifican ni sobrescriben datos históricos. <span class="chip st-proy">Proyectado</span></div>
  <div class="card"><h3>Parámetros del escenario</h3>
    <div class="filters" style="justify-content:flex-start">
      <div class="f"><label>Escenario</label><select id="sScen">${['conservador', 'base', 'optimista', 'personalizado'].map(s => `<option ${sim.scenario === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="f"><label>Crecimiento platos %</label><input type="number" id="sG" step="0.5" value="${sim.growth}"></div>
      <div class="f"><label>Meses adelante</label><input type="number" id="sM" min="1" max="12" value="${sim.months}"></div>
      <div class="f"><label>Modelo de requerimiento</label><select id="sModel">${D.models.models.map(m => `<option value="${m.id}" ${model.id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <div class="f"><label>&nbsp;</label><button class="ghost" id="sReset">Restablecer ajustes por cocina</button></div>
      <div class="f"><label>&nbsp;</label><button id="sDl">Descargar escenario</button></div>
    </div>
    <div class="note" style="margin-top:8px">Base: ${mlabel(base)}${isPartial(c, base) ? ' (proyectado a mes completo)' : ''} → Proyección: <b>${mlabel(target)}</b>. Escenarios predefinidos: conservador +3 %, base +8 %, optimista +15 % sobre la base. Puedes fijar un crecimiento o una planta activa distinta por cocina en la tabla.</div>
  </div>
  <div class="grid g6">
    ${kpi('Platos proyectados', fmt(T(r => r.proj)), `Base ${fmt(T(r => r.platosBase))}`, C.vol)}
    ${kpi('Personas requeridas', fmt(T(r => r.req)), `Actual ${fmt(T(r => r.reqBase))} · ${sgn(T(r => r.req) - T(r => r.reqBase))}`, C.req)}
    ${kpi('Personas activas', fmt(tAct), 'Con ajustes del escenario', C.act)}
    ${kpi('Planta autorizada', fmt(T(r => r.aut)), '', C.aut)}
    ${kpi('Déficit / exceso', `<span class="${tAct - tReqA < 0 ? 'neg' : 'pos'}">${sgn(tAct - tReqA)}</span>`, `${res.filter(r => r.gap < 0).length} cocinas en déficit`)}
    ${kpi('Productividad esperada', fmt(tAct ? sumN(res.filter(r => r.act), r => r.proj) / tAct : null), 'platos/persona/mes')}
  </div>
  <div class="card"><h3>Resultado por cocina <span class="hint">edita “Crec. %” o “Activa sim.” para ajustar una cocina</span></h3>
  <div class="tbl-wrap"><table><thead><tr><th class="l">Cocina</th><th class="l">Ciudad</th><th>Platos base</th><th>Crec. %</th><th>Platos proy.</th><th>Req. actual</th><th>Req. proy.</th><th>Δ req.</th><th>Autorizada</th><th>Activa sim.</th><th>Act − Req</th><th>Aut − Req</th><th>Pl/pers. proy.</th></tr></thead>
  <tbody>${res.sort((a, b) => (a.gap ?? 99) - (b.gap ?? 99)).map(r => `<tr><td class="l"><b>${esc(r.k)}</b></td><td class="l">${esc(r.city)}</td><td>${fmt(r.platosBase)}</td>
    <td><input class="cell" type="number" step="0.5" data-g="${esc(r.k)}" value="${(r.g * 100).toFixed(1)}" style="${sim.perK[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td>${fmt(r.proj)}</td><td>${fmt(r.reqBase)}</td><td>${fmt(r.req)}</td><td>${sgn(r.req - r.reqBase)}</td><td>${fmt(r.aut)}</td>
    <td><input class="cell" type="number" step="1" data-a="${esc(r.k)}" value="${r.act ?? ''}" style="${sim.actOverride[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td class="${r.gap < 0 ? 'neg' : ''}">${sgn(r.gap)}</td><td>${sgn(r.gapAut)}</td><td>${fmt(r.prod)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card"><h3>Comparación de escenarios (mismo mes de proyección)</h3>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Escenario</th><th>Crecimiento</th><th>Platos</th><th>Requeridas (${esc(model.id)})</th><th>Activas actuales</th><th>Brecha</th><th>Solicitud neta*</th></tr></thead><tbody>
    ${Object.entries(SCEN).map(([n, g]) => { const rq = sum(rows, r => requerido(r.platosEq * (1 + g), model)); const ac = sumN(rows, r => r.act); const rqA = sum(rows.filter(r => r.act != null), r => requerido(r.platosEq * (1 + g), model)); const need = sum(rows.filter(r => r.act != null), r => Math.max(0, requerido(r.platosEq * (1 + g), model) - r.act));
      return `<tr><td class="l">${n}</td><td>${pct(g, 0)}</td><td>${fmt(sum(rows, r => r.platosEq * (1 + g)))}</td><td>${fmt(rq)}</td><td>${fmt(ac)}</td><td class="${ac - rqA < 0 ? 'neg' : 'pos'}">${sgn(ac - rqA)}</td><td>${fmt(need)}</td></tr>`; }).join('')}
    </tbody></table></div><div class="note">*Solicitud neta = suma de déficits por cocina, sin compensar con excesos de otras cocinas (la redistribución se evalúa aparte).</div></div>`;

  $('#sScen').onchange = e => { sim.scenario = e.target.value; if (SCEN[sim.scenario] != null) sim.growth = SCEN[sim.scenario] * 100; viewSimulador(); };
  $('#sG').onchange = e => { sim.growth = +e.target.value; sim.scenario = 'personalizado'; viewSimulador(); };
  $('#sM').onchange = e => { sim.months = Math.max(1, +e.target.value); viewSimulador(); };
  $('#sModel').onchange = e => { sim.model = e.target.value; viewSimulador(); };
  $('#sReset').onclick = () => { sim.perK = {}; sim.actOverride = {}; viewSimulador(); };
  document.querySelectorAll('input[data-g]').forEach(i => i.onchange = () => { sim.perK[i.dataset.g] = +i.value; viewSimulador(); });
  document.querySelectorAll('input[data-a]').forEach(i => i.onchange = () => { sim.actOverride[i.dataset.a] = i.value === '' ? null : +i.value; viewSimulador(); });
  $('#sDl').onclick = () => downloadCSV(`escenario_${c}_${target}.csv`, res, [['k', 'kitchen_id'], ['city', 'ciudad'], [r => r.platosBase?.toFixed(0), 'platos_base'], [r => (r.g * 100).toFixed(1), 'crecimiento_pct'], [r => r.proj?.toFixed(0), 'platos_proyectados'], ['reqBase', 'requeridas_actual'], ['req', 'requeridas_proyectadas'], ['aut', 'autorizada'], ['act', 'activa_simulada'], ['gap', 'brecha_act_req'], ['gapAut', 'brecha_aut_req']]);
}

// ------------------------------------------------------------------ vista: metodología
function viewMetodologia() {
  renderFilters({});
  const ms = D.models.models;
  $('#content').innerHTML = `
  <div class="grid g2">
  <div class="card"><h3>Fórmulas del motor</h3><div class="formula">Platos del mes        = Σ unidades principales de pedidos Finalized (order_items)
Platos proyectados   = platos / días transcurridos × días del mes   (solo mes en curso)
Personas requeridas  = ROUND( pendiente × platos_mes + intercepto )  (por cocina; no aplica a CP)
Brecha vs requerido  = activa − requerida      (negativo = déficit)
Brecha autorizada    = autorizada − requerida
Cobertura de planta  = activa / autorizada
Utilización          = requerida / activa
Platos/persona (mes) = platos_mes / activa
Platos/persona (día) = platos / días con venta / activa
IF                   = 1 − Σ órdenes con queja / Σ órdenes</div>
  <p class="note">Agregados de país o ciudad: la productividad se muestra como <b>ratio de totales</b> (Σ platos / Σ activos) y, aparte, como <b>promedio de ratios</b> por cocina. Las brechas agregadas solo suman cocinas que tienen tanto planta activa como requerimiento: un dato faltante nunca se cuenta como cero.</p></div>
  <div class="card"><h3>Parámetros</h3>
    ${Object.keys(COUNTRIES).map(c => `<div class="f" style="margin-bottom:8px"><label>Modelo ${COUNTRIES[c]} <span class="badge">${D.models.country_defaults[c].status}</span></label><select data-mc="${c}">${ms.map(m => `<option value="${m.id}" ${modelFor(c).id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>`).join('')}
    <div class="f" style="margin-bottom:8px"><label>Tolerancia para “planta adecuada” (personas)</label><input type="number" id="pTol" min="0" max="3" value="${S.params.tolerancia}"></div>
    <p class="note">Los cambios aplican a toda la sesión. Para hacerlos permanentes, edita <span class="mono">config/capacity_models.json</span> y vuelve a generar <span class="mono">data.json</span>.</p></div>
  </div>
  <div class="card"><h3>Modelos de dimensionamiento</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Modelo</th><th>Pendiente</th><th>Intercepto</th><th class="l">Tipo</th><th class="l">Periodo de ajuste</th><th class="l">Origen</th><th class="l">Validación</th></tr></thead>
    <tbody>${ms.map(m => `<tr><td class="l"><b>${esc(m.name)}</b></td><td>${m.slope}</td><td>${m.intercept}</td><td class="l">${esc(m.type)}</td><td class="l">${m.fit_period || '—'} · ${m.fit_country}</td><td class="l" style="white-space:normal;max-width:320px">${esc(m.source)}</td><td class="l" style="white-space:normal;max-width:260px">${m.validated ? '✔ ' : '✖ '}${esc(m.validation_note || '')}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">El Modelo 1 es una regresión lineal de planta activa contra platos mensuales en las cocinas de México (oct-2025). Describe cuánta gente se tiene por volumen; no es un estándar de capacidad. Colombia y Perú lo usan como referencia hasta re-estimarlo con su propia planta.</p></div>
  <div class="grid g2">
    <div class="card"><h3>Fuentes</h3><table><tbody>${Object.entries(D.meta.fuentes).map(([k, v]) => `<tr><td class="l">${k.replace('_', ' ')}</td><td class="l" style="white-space:normal">${esc(v)}</td></tr>`).join('')}</tbody></table>
      <p class="note">Datos generados: ${D.meta.generado} · Ventas hasta ${D.meta.corte_ventas}.</p></div>
    <div class="card"><h3>Buffers y On Time</h3><p class="note"><b>102 % / 105 %:</b> en el Excel son rótulos; en la práctica People autoriza personas adicionales por novedades (< 102/105 %, incapacidad + 30 días, preventivos/litigios). México al 23-nov-2026: ${sum(D.meta.people_mex_resumen, x => x.adic)} adicionales sobre ${sum(D.meta.people_mex_resumen, x => x.aut)} autorizadas. No se aplican como multiplicador.</p>
      <p class="note"><b>On Time:</b> no entra en el cálculo de requerimiento (solo depende de platos y modelo). La fórmula de OT del Excel original estaba mal construida. Si se requiere como contexto, la alternativa disponible es WTS (Rappi/Uber/DiDi), con un hueco de datos feb–may 2026.</p></div>
  </div>`;
  document.querySelectorAll('select[data-mc]').forEach(s => s.onchange = () => { S.params.modelo[s.dataset.mc] = s.value; });
  $('#pTol').onchange = e => { S.params.tolerancia = Math.max(0, +e.target.value); };
}

// ------------------------------------------------------------------ vista: calidad
function viewCalidad() {
  renderFilters({});
  const ms = months();
  const cov = (c, m, f) => { const rs = D.rows.filter(r => r.c === c && r.m === m && K[r.k]?.type === 'KITCHEN' && r.platos); return rs.length ? rs.filter(f).length / rs.length : null; };
  const cell = v => v == null ? '<td class="na">—</td>' : `<td style="background:${v >= 0.95 ? '#E3F2EA' : v >= 0.5 ? '#FBF1D9' : '#F9E5E3'}">${pct(v, 0)}</td>`;
  const dup = (() => { const s = new Set(), d = []; D.rows.forEach(r => { const k = r.c + r.m + r.k; if (s.has(k)) d.push(k); s.add(k); }); return d.length; })();
  $('#content').innerHTML = `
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
    <tr><td class="l">Turnos (Avatar)</td>${ms.map(m => cell(cov(c, m, r => r.horas))).join('')}</tr></tbody></table></div>`).join('')}
  </div>`;
}

// ------------------------------------------------------------------ router
const TITLES = { resumen: 'Resumen general', pais: '', cocina: 'Detalle por cocina', simulador: 'Simulador de planta', metodologia: 'Metodología', calidad: 'Calidad de datos' };
function go(view, country) {
  S.view = view; if (view === 'pais') paisTab = 'planta'; if (country) { S.country = country; S.city = ''; S.month = defaultMonth(country); }
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.view === view && (view !== 'pais' || a.dataset.country === S.country)));
  render();
}
function render() {
  destroyCharts();
  if (!S.month || !months(S.country).includes(S.month)) S.month = defaultMonth(S.country);
  $('#viewTitle').textContent = S.view === 'pais' ? `Análisis · ${COUNTRIES[S.country]}` : TITLES[S.view];
  $('#viewSub').textContent = S.view === 'pais' || S.view === 'resumen' ? `${COUNTRIES[S.country]} · ${mlabel(S.month)}${S.city ? ' · ' + S.city : ''} · Modelo: ${modelFor(S.country).name}` : '';
  ({ resumen: viewResumen, pais: viewPais, cocina: viewCocina, simulador: viewSimulador, metodologia: viewMetodologia, calidad: viewCalidad })[S.view]();
}

async function loadData() {
  // 1) API en vivo (Redshift + People); 2) respaldo estático si la API falla o no está configurada
  try {
    const r = await fetch('/api/data');
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detalle || `HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    console.warn('API no disponible, uso data.json:', e.message);
    const d = await (await fetch('data.json')).json();
    d.meta.origen = 'estatico'; d.meta.error_api = e.message;
    return d;
  }
}
loadData().then(d => {
  D = d; K = Object.fromEntries(d.kitchens.map(k => [k.id, k]));
  S.month = defaultMonth(S.country);
  const live = d.meta.origen === 'redshift';
  $('#sideFoot').innerHTML = `<span style="color:${live ? '#5DD39E' : '#F1C40F'}">●</span> ${live ? 'En vivo · Redshift' : 'Respaldo estático'}<br>Ventas hasta ${d.meta.corte_ventas}<br>Actualizado ${String(d.meta.generado).replace('T', ' ')} UTC<br>People: ${String(d.meta.people_generado || '').slice(0, 10)}`;
  if (!live) d.quality.unshift({ nivel: 'alta', pais: 'TODOS', msg: `La API no respondió (${d.meta.error_api || 'sin detalle'}); se muestran los datos estáticos del ${d.meta.corte_ventas}.` });
  document.querySelectorAll('#nav a').forEach(a => a.onclick = () => go(a.dataset.view, a.dataset.country));
  render();
}).catch(e => { $('#content').innerHTML = `<div class="card">No se pudieron cargar los datos: ${esc(e.message)}</div>`; });
