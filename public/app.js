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
const horasProdReales = r => (r.horas != null && r.turnos) ? r.horas - r.turnos * noProdTurno() : null;
/** Calibra por país: horas_productivas = a + b × platos, con OLS sobre cocina-mes de buen desempeño. */
function calibrate() {
  const p = P3(), out = {};
  for (const c of Object.keys(COUNTRIES)) {
    const ms = [...new Set(D.rows.filter(r => r.c === c && !r.parcial && r.turnos).map(r => r.m))].sort().slice(-p.calib_meses);
    const base = D.rows.filter(r => r.c === c && ms.includes(r.m) && !r.parcial && K[r.k]?.tipo === 'Cocina'
      && r.platos >= p.platos_min_calib && r.turnos && r.if_ord)
      .map(r => ({ k: r.k, m: r.m, x: r.platos, y: horasProdReales(r), ifv: 1 - r.if_quejas / r.if_ord, ef: (r.extras_falta || 0) / r.horas }))
      .filter(o => o.y > 0);
    const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
    const mIf = med(base.map(o => o.ifv)), mEf = med(base.map(o => o.ef));
    let sample = base.filter(o => o.ifv >= mIf && o.ef <= mEf), criterio = 'benchmark';
    if (sample.length < 15) { sample = base; criterio = 'todas (benchmark con pocos datos)'; }
    const n = sample.length;
    if (n < 5) { out[c] = null; continue; }
    const mx = sample.reduce((s, o) => s + o.x, 0) / n, my = sample.reduce((s, o) => s + o.y, 0) / n;
    let sxy = 0, sxx = 0, syy = 0; for (const o of sample) { sxy += (o.x - mx) * (o.y - my); sxx += (o.x - mx) ** 2; syy += (o.y - my) ** 2; }
    const b = sxy / sxx, a = my - b * mx;
    out[c] = { a, b, n, nTotal: base.length, r2: sxy * sxy / (sxx * syy), meses: ms, criterio, mIf, mEf,
      pph: sample.reduce((s, o) => s + o.x, 0) / sample.reduce((s, o) => s + o.y, 0) };
  }
  D.calib = out;
}
function horasReq(platosMes, country) {
  const cal = D.calib?.[country]; if (platosMes == null || !cal) return null;
  return Math.max(0, cal.a + cal.b * platosMes);
}
function requerido(platosMes, model, country, month) {
  if (platosMes == null || !model) return null;
  if (model.type === 'horas') {
    const hr = horasReq(platosMes, country); if (hr == null) return null;
    const p = model.params;
    return Math.max(p.min_personas, roundHalfUp(hr * (1 + p.buffer_pct / 100) / horasProdPersona(country, month)));
  }
  return roundHalfUp(model.slope * platosMes + model.intercept);
}
/** Enriquecer una fila (cocina-mes) con métricas calculadas. */
function calc(r, model) {
  const k = K[r.k] || {};
  const o = Object.assign({}, r);
  o.name = k.name; o.type = k.type; o.city = k.city;
  o.isCP = k.tipo === 'CP' || k.type === 'PRODUCTION_CENTER';
  o.isPF = false;   // puntos físicos y Cinnabon quedan fuera del análisis (Maestro de KPIs)
  o.platosEq = r.platos == null ? null : (r.parcial ? r.platos / r.dias_trans * r.dias_mes : r.platos);
  // Sin sugerida: CP, cocinas inactivas o sin operación real en el mes (menos de N platos proyectados)
  o.sinOperacion = !o.isCP && (k.status !== 'ACTIVE' || (o.platosEq ?? 0) < (P3().platos_min_operacion ?? 0));
  o.req = (o.isCP || o.isPF || o.sinOperacion) ? null : requerido(o.platosEq, model || modelFor(r.c), r.c, r.m);
  o.hpReal = horasProdReales(r);
  o.hpReq = (o.isCP || o.isPF || o.sinOperacion) ? null : horasReq(o.platosEq, r.c);
  o.pph = (o.hpReal && r.platos) ? r.platos / o.hpReal : null;
  o.hpPersona = horasProdPersona(r.c, r.m);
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
  return D.rows.filter(r => (country === 'ALL' || r.c === country) && r.m === month && (!city || r.city === city))
    .map(r => calc(r)).filter(r => !(S.params.sinCP && r.isCP && r.platos == null && r.act == null && r.aut == null));
}
function kitchenRows(o) { return o.filter(r => !r.isCP && !r.isPF); }
function aggregate(rows) {
  const kit = kitchenRows(rows);
  const withAll = kit.filter(r => r.act != null && r.req != null);
  const a = {
    aut: sumN(rows, r => r.aut), act: sumN(rows, r => r.act),
    req: sumN(kit, r => r.req), platos: sumN(kit, r => r.platos), platosEq: sumN(kit, r => r.platosEq),
    pedidos: sumN(kit, r => r.pedidos), vac: sumN(rows, r => r.vac), retiros: sumN(rows, r => r.retiros), retVol: sumN(rows, r => r.ret_vol),
    actPeople: sumN(rows, r => r.act_people),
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
  // Base comparable con la sugerida: solo cocinas que tienen planta sugerida (con ventas en el mes)
  const base = kit.filter(r => r.req != null);
  a.autBase = sumN(base, r => r.aut); a.actBase = sumN(base, r => r.act);
  const cps = rows.filter(r => r.isCP);
  a.autCP = sumN(cps, r => r.aut); a.actCP = sumN(cps, r => r.act);
  const otros = kit.filter(r => r.req == null && (r.aut || r.act));
  a.autOtros = sumN(otros, r => r.aut); a.actOtros = sumN(otros, r => r.act);
  a.otrosTxt = otros.map(r => `${r.k} (${r.aut ?? 0} aut / ${r.act ?? 0} act)`).join(', ');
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
function months(country) { return [...new Set(D.rows.filter(r => !country || country === 'ALL' || r.c === country).map(r => r.m))].sort(); }
function defaultMonth(country) {
  if (country === 'ALL') return Object.keys(COUNTRIES).map(c => defaultMonth(c)).sort()[0];
  const ms = months(country).filter(m => D.rows.some(r => r.c === country && r.m === m && r.act != null));
  return ms.length ? ms[ms.length - 1] : months(country).slice(-1)[0];
}
function cities(country) { return [...new Set(D.kitchens.filter(k => country === 'ALL' || k.country === country).map(k => k.city))].sort(); }
const isPartial = (country, m) => D.rows.some(r => (country === 'ALL' || r.c === country) && r.m === m && r.parcial);

// ------------------------------------------------------------------ filtros
const FLAGS = { COL: '🇨🇴', MEX: '🇲🇽', PER: '🇵🇪', ALL: '🌐' };
const SW_NAMES = { COL: 'Colombia', MEX: 'México', PER: 'Perú', ALL: 'Global' };
function renderFilters(opts) {
  const f = $('#filters'); let h = '';
  const CC = opts.cc || S.country;
  if (opts.country) h += `<div class="f"><label>País</label><select id="fCountry">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${S.country === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
  if (opts.month) {
    const ms = months(CC).slice().reverse();
    h += `<div class="f"><label>Mes</label><select id="fMonth">${ms.map(m => `<option value="${m}" ${S.month === m ? 'selected' : ''}>${mlabel(m)}${isPartial(CC, m) ? ' (parcial)' : ''}</option>`).join('')}</select></div>`;
  }
  if (opts.city) h += `<div class="f"><label>Ciudad</label><select id="fCity"><option value="">Todas</option>${cities(CC).map(c => `<option ${S.city === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`;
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
  ${partial ? `<div class="warn">Mes en curso con datos hasta el ${D.meta.corte_ventas}. Los platos se proyectan a mes completo (run-rate) para calcular la planta sugerida; la variación frente al mes anterior usa la proyección.</div>` : ''}
  <div class="section-title">Personal</div>
  <div class="grid g4">
    ${kpi('Planta autorizada · cocinas', fmt(a.autBase), `${c === 'PER' ? 'Avatar' : 'People'} · ${baseDet(a, 'aut')}`, C.aut)}
    ${kpi('Planta activa · cocinas', fmt(a.actBase), a.act == null ? 'Sin dato de Avatar para el mes' : `Avatar · ${baseDet(a, 'act')}`, C.act)}
    ${kpi('Planta sugerida', fmt(a.req), `${model.name.split('–')[0].trim()} · solo cocinas de delivery`, C.req)}
    ${kpi('Cobertura de planta', pct(a.cob), 'Activa / autorizada')}
  </div>
  <div class="grid g4">
    ${kpi('Brecha activa − sugerida', `<span class="${a.gapAct < 0 ? 'neg' : 'pos'}">${sgn(a.gapAct)}</span>`, `${a.nEval} cocinas con ambos datos`)}
    ${kpi('Brecha autorizada − sugerida', `<span class="${a.gapAut < 0 ? 'neg' : 'pos'}">${sgn(a.gapAut)}</span>`, 'Cocinas con autorizada')}
    ${kpi('Vacantes pendientes', fmt(a.vac), c === 'PER' ? 'No reportadas por People' : 'Netas (People)')}
    ${kpi('Retiros del mes', fmt(a.retiros), a.retVol != null ? `Avatar · ${fmt(a.retVol)} voluntarios` : 'Avatar')}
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
    <div class="card"><h3>Distribución de cocinas según estado de planta <span class="hint">activa vs sugerida · tolerancia ±${S.params.tolerancia}</span></h3>${statusStack(a)}
      <div class="note" style="margin-top:8px">IF del periodo: <b>${pct(a.ifv, 2)}</b> · Horas extra por falta de personal: <b>${fmt(a.extrasFalta)}</b> de ${fmt(a.extras)} horas extra.</div></div>
    <div class="card"><h3>Comparativo de países <span class="hint">cada país en su último mes con planta</span></h3>
      <div class="tbl-wrap"><table><thead><tr><th>País</th><th>Mes</th><th>Autorizada</th><th>Activa</th><th>Sugerida</th><th>Brecha act−sug</th><th>Platos/pers.</th><th>IF</th></tr></thead>
      <tbody>${comp.map(x => `<tr><td>${COUNTRIES[x.cc]}</td><td>${mlabel(x.mm)}</td><td>${fmt(x.a.aut)}</td><td>${fmt(x.a.act)}</td><td>${fmt(x.a.req)}</td><td class="${x.a.gapAct < 0 ? 'neg' : 'pos'}">${sgn(x.a.gapAct)}</td><td>${fmt(x.a.prod)}</td><td>${pct(x.a.ifv, 2)}</td></tr>`).join('')}</tbody></table></div>
      <div class="note">Los indicadores se calculan por país; la tabla solo los pone lado a lado.</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Planta autorizada vs activa vs sugerida por ciudad</h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Sugerida']])}<div class="chart-box"><canvas id="chCity"></canvas></div></div>
    <div class="card"><h3>Evolución mensual de personal</h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Sugerida', 1]])}<div class="chart-box"><canvas id="chEvo"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Volumen mensual de platos <span class="hint">mes parcial proyectado</span></h3><div class="chart-box sm"><canvas id="chVol"></canvas></div></div>
    <div class="card"><h3>Productividad: platos por persona activa (mes)</h3><div class="chart-box sm"><canvas id="chProd"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Cocinas con mayor déficit <span class="hint">activa − sugerida</span></h3>${rankBars(def, 'gapAct', C.def)}</div>
    <div class="card"><h3>Cocinas con mayor exceso <span class="hint">activa − sugerida</span></h3>${rankBars(exc, 'gapAct', C.exc)}</div>
  </div>`;

  // por ciudad
  const byCity = {};
  rows.forEach(r => { const x = byCity[r.city] = byCity[r.city] || { aut: 0, act: 0, req: 0 }; x.aut += r.aut || 0; x.act += r.act || 0; x.req += r.req || 0; });
  const cl = Object.keys(byCity).sort((x, y) => byCity[y].act - byCity[x].act);
  mkChart($('#chCity'), { type: 'bar', data: { labels: cl, datasets: [
    { label: 'Autorizada', data: cl.map(x => byCity[x].aut), backgroundColor: C.aut, borderRadius: 4, maxBarThickness: 18 },
    { label: 'Activa', data: cl.map(x => byCity[x].act), backgroundColor: C.act, borderRadius: 4, maxBarThickness: 18 },
    { label: 'Sugerida', data: cl.map(x => byCity[x].req), backgroundColor: C.req, borderRadius: 4, maxBarThickness: 18 }] },
    options: { scales: { x: { grid: { display: false } }, y: { beginAtZero: true } } } });
  // evolución
  const ms = months(c);
  const ev = ms.map(mm => aggregate(rowsFor(c, mm, S.city)));
  mkChart($('#chEvo'), { type: 'line', data: { labels: ms.map(mlabel), datasets: [
    { label: 'Autorizada', data: ev.map(x => x.aut), borderColor: C.aut, backgroundColor: C.aut, borderWidth: 2, pointRadius: 2, spanGaps: false },
    { label: 'Activa', data: ev.map(x => x.act), borderColor: C.act, backgroundColor: C.act, borderWidth: 2, pointRadius: 2 },
    { label: 'Sugerida', data: ev.map(x => x.req), borderColor: C.req, backgroundColor: C.req, borderWidth: 2, borderDash: [5, 4], pointRadius: 2 }] },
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
  ['aut', 'Autorizada'], ['act', 'Activa'], ['req', 'Sugerida'],
  ['gapAct', 'Act − Sug', r => `<span class="${r.gapAct < 0 ? 'neg' : r.gapAct > 0 ? '' : 'pos'}">${sgn(r.gapAct)}</span>`],
  ['gapAut', 'Aut − Sug', r => sgn(r.gapAut)], ['cob', 'Cobertura', r => pct(r.cob, 0)], ['util', 'Utilización', r => pct(r.util, 0)],
  ['vac', 'Vacantes'], ['retiros', 'Retiros'], ['platos', 'Platos'], ['pedidos', 'Pedidos'],
  ['prodMes', 'Platos/pers.', r => fmt(r.prodMes)], ['pph', 'Pl/h prod.', r => fmt(r.pph, 1)],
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
  document.querySelectorAll(`#${id} tr.click`).forEach(tr => tr.onclick = () => { S.kitchen = tr.dataset.k; if (K[tr.dataset.k]) S.country = K[tr.dataset.k].country; go('cocina'); });
}
let paisTab = 'planta';
function viewPais() {
  const c = S.paisSel || S.country;
  if (!months(c).includes(S.month)) S.month = defaultMonth(c);
  renderFilters({ month: true, city: true, cc: c });
  const m = S.month;
  const sw = `<div class="pais-switch">${['COL', 'MEX', 'PER', 'ALL'].map(k => `<button data-sw="${k}" class="${c === k ? 'on' : ''}"><span class="flag">${FLAGS[k]}</span>${SW_NAMES[k]}</button>`).join('')}</div>`;
  const rows = rowsFor(c, m, S.city), a = aggregate(rows), p = aggregate(rowsFor(c, prevMonth(m), S.city));
  const kit = kitchenRows(rows);
  $('#content').innerHTML = `
  ${sw}
  ${c === 'ALL' ? `<div class="note">Vista global: suma de personas y platos de los tres países, cada cocina con la sugerida de su propio país. Para analizar un país úsalo por separado.</div>` : ''}
  ${isPartial(c, m) ? `<div class="warn">Mes parcial (datos hasta ${D.meta.corte_ventas}). Planta sugerida y productividad mensual usan platos proyectados a mes completo.</div>` : ''}
  <div class="grid g6">
    ${kpi('Autorizada cocinas', fmt(a.autBase), baseDet(a, 'aut'), C.aut)}${kpi('Activa cocinas', fmt(a.actBase), baseDet(a, 'act'), C.act)}
    ${kpi('Sugerida', fmt(a.req), `Aut − Sug: <b class="${a.gapAut < 0 ? 'neg' : 'pos'}">${sgn(a.gapAut)}</b>`, C.req)}
    ${kpi('Act − Sug', `<span class="${a.gapAct < 0 ? 'neg' : 'pos'}">${sgn(a.gapAct)}</span>`, `${a.nDef} en déficit · ${a.nExc} en exceso`)}
    ${kpi('Platos', fmt(a.platosEq), isPartial(c, m) ? 'proyectado' : deltaTxt(a.platosEq, p.platosEq), C.vol)}
    ${kpi('IF', pct(a.ifv, 2), `${fmt(a.ifQ)} quejas / ${fmt(a.ifOrd)} órdenes`)}
  </div>
  <div class="card">
    <div class="tabs">${[['planta', 'Planta actual vs sugerida'], ['volumen', 'Volumen'], ['productividad', 'Productividad'], ['relaciones', 'Relaciones']].map(([k, t]) => `<a data-t="${k}" class="${paisTab === k ? 'on' : ''}">${t}</a>`).join('')}</div>
    <div id="tabBody"></div>
  </div>`;
  document.querySelectorAll('.tabs a').forEach(t => t.onclick = () => { paisTab = t.dataset.t; viewPais(); });
  document.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => {
    S.paisSel = b.dataset.sw; if (b.dataset.sw !== 'ALL') S.country = b.dataset.sw;
    S.city = ''; S.month = defaultMonth(S.paisSel); render(); });
  const body = $('#tabBody');

  if (paisTab === 'planta') {
    const cols = c === 'ALL' ? [['c', 'País', r => `${FLAGS[r.c]} ${r.c}`], ...TBL_COLS] : TBL_COLS;
    body.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><div class="note">Clic en una cocina para ver su ficha. Clic en un encabezado para ordenar. Faltantes se muestran como “—”, nunca como cero.</div>
      <button class="ghost" id="dl">Descargar CSV</button></div>${table(rows, 'tPais', cols)}`;
    bindTable('tPais', viewPais);
    $('#dl').onclick = () => downloadCSV(`planta_${c}_${m}.csv`, rows, [['c', 'pais'], ['m', 'mes'], ['k', 'kitchen_id'], ['city', 'ciudad'], ['aut', 'autorizada'], ['act', 'activa'], ['req', 'sugerida'], ['gapAct', 'brecha_act_sug'], ['gapAut', 'brecha_aut_sug'], [r => r.cob?.toFixed(3), 'cobertura'], ['vac', 'vacantes'], ['retiros', 'retiros'], ['platos', 'platos'], [r => r.platosEq?.toFixed(0), 'platos_proyectados'], ['pedidos', 'pedidos'], [r => r.prodMes?.toFixed(1), 'platos_persona_mes'], [r => r.prodDia?.toFixed(2), 'platos_persona_dia'], [r => r.ifv?.toFixed(4), 'if'], ['extras_falta', 'horas_extra_falta_personal'], ['estado', 'estado']]);
  }
  if (paisTab === 'volumen') {
    body.innerHTML = `<div class="grid g2">
      <div><h3 style="font-size:12px">Platos por cocina (${mlabel(m)})</h3><div class="chart-box" style="height:${Math.max(260, kit.filter(r => r.platos).length * 18 + 40)}px"><canvas id="chK"></canvas></div></div>
      <div><h3 style="font-size:12px">Evolución mensual · platos y pedidos</h3>${legend([[C.vol, 'Platos'], ['#156082', 'Pedidos']])}<div class="chart-box lg"><canvas id="chM"></canvas></div></div></div>`;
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
    const panel = D.rows.filter(r => c === 'ALL' || r.c === c).map(r => calc(r)).filter(r => !r.isCP && r.gapAct != null && r.ifv != null && r.ifv < 0.999 && r.if_ord > 300 && !r.parcial);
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
      <div><h3 style="font-size:12px">Brecha de personal (% de la sugerida) vs IF · cada punto = cocina-mes</h3><div class="chart-box lg"><canvas id="chS1"></canvas></div></div>
      <div><h3 style="font-size:12px">Brecha de personal vs % de horas extra por falta de personal</h3><div class="chart-box lg"><canvas id="chS2"></canvas></div></div>
    </div>
    <div class="note" style="margin-top:8px">Correlación de Pearson sobre meses completos con más de 300 órdenes; se excluyen cocinas con IF de 100 % (sin reseñas, p. ej. canales POS). Una asociación no prueba causalidad: el volumen, la mezcla de marcas, la antigüedad del equipo o la rotación pueden explicar ambos indicadores a la vez.</div>`;
    const sc = (el, pts, ylab, yfmt) => mkChart(el, { type: 'scatter', data: { datasets: [{ data: pts, backgroundColor: pts.map(p => p.x < 0 ? 'rgba(192,57,43,.55)' : p.x > 0 ? 'rgba(183,134,11,.55)' : 'rgba(46,139,87,.6)'), pointRadius: 4, pointHoverRadius: 6 }] },
      options: { interaction: { mode: 'nearest', intersect: true }, plugins: { tooltip: { callbacks: { label: ctx => `${ctx.raw.k} ${mlabel(ctx.raw.m)} · brecha ${fmt(ctx.raw.x, 0)} % · ${ylab} ${yfmt(ctx.raw.y)}` } } },
        scales: { x: { title: { display: true, text: 'Brecha activa − sugerida (% de la sugerida)' } }, y: { title: { display: true, text: ylab } } } } });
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
    if (cur.gapAct < 0) out.push(`La cocina opera con <b>${Math.abs(cur.gapAct)} persona(s) menos</b> de las sugeridas por el modelo (${cur.act} activas vs ${cur.req} sugeridas).`);
    else if (cur.gapAct > 0) out.push(`La planta activa supera la planta sugerida en <b>${cur.gapAct} persona(s)</b> (${cur.act} vs ${cur.req}).`);
    else out.push(`La planta activa coincide con la planta sugerida por el modelo (${cur.req}).`);
    if (prev?.gapAct != null && prev.gapAct !== cur.gapAct) out.push(`La brecha frente a la sugerida pasó de ${sgn(prev.gapAct)} a ${sgn(cur.gapAct)}.`);
  } else out.push('No hay planta activa reportada para este mes, por lo que no se evalúa la brecha.');
  if (cur.hpReal != null && cur.hpReq != null && !cur.parcial) {
    const d = cur.hpReal / cur.hpReq - 1;
    if (Math.abs(d) >= 0.05) out.push(`La cocina registró ${fmt(cur.hpReal)} horas productivas frente a ${fmt(cur.hpReq)} que pide el modelo para su volumen (${d > 0 ? '+' : ''}${pct(d, 0)}): ${d > 0 ? 'usa más horas que una cocina de referencia para producir lo mismo' : 'produce su volumen con menos horas que la referencia, posible sobrecarga'}.`);
  }
  if (cur.gapAut != null && cur.gapAut < 0) out.push(`La planta autorizada (${cur.aut}) está por debajo de la sugerida: ajustar solo la contratación no cerraría la brecha; habría que revisar la autorización.`);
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
    ${kpi('Planta autorizada', fmt(c.aut), c.aut_src ? `Fuente: ${c.aut_src}` : '', C.aut)}${kpi('Planta activa', fmt(c.act), `${c.act_src === 'avatar' ? 'Avatar' : ''}${c.act_people != null ? ` · People: ${fmt(c.act_people)}` : ''} ${deltaTxt(c.act, prev?.act)}`, C.act)}
    ${kpi('Planta sugerida', (c.isCP || c.isPF) ? 'n/a' : fmt(c.req), (c.isCP || c.isPF) ? 'El modelo aplica solo a cocinas de delivery' : `Platos mes: ${fmt(c.platosEq)}`, C.req)}
    ${kpi('Diferencia act − req', `<span class="${c.gapAct < 0 ? 'neg' : 'pos'}">${sgn(c.gapAct)}</span>`, c.estado ? chip(c.estado) : '')}
    ${kpi('Cobertura', pct(c.cob, 0), 'Activa / autorizada')}
  </div>
  <div class="grid g5">
    ${kpi('Platos terminados', fmt(c.platos), c.parcial ? `Parcial · proyección ${fmt(c.platosEq)}` : deltaTxt(c.platosEq, prev?.platosEq), C.vol)}
    ${kpi('Pedidos', fmt(c.pedidos), c.dias ? `${c.dias} días con venta` : '')}
    ${kpi('Platos por persona', fmt(c.prodMes), `${fmt(c.prodDia, 1)} por día`)}
    ${kpi('IF', pct(c.ifv, 2), c.if_quejas != null ? `${fmt(c.if_quejas)} quejas` : '')}
    ${kpi('Horas productivas', fmt(c.hpReal), c.hpReq != null ? `Necesarias: ${fmt(c.hpReq)} · ${fmt(c.pph, 1)} platos/h` : '')}
  </div>
  <div class="card"><h3>Diagnóstico automático <span class="hint">generado con los datos del periodo</span></h3><div class="diag">${diagnostico(cur, prev, hist.filter(h => h.m <= S.month))}</div></div>
  <div class="grid g2">
    <div class="card"><h3>Histórico de personal</h3>${legend([[C.aut, 'Autorizada'], [C.act, 'Activa'], [C.req, 'Sugerida', 1]])}<div class="chart-box"><canvas id="chH1"></canvas></div></div>
    <div class="card"><h3>Platos terminados por mes <span class="hint">barra clara = mes parcial proyectado</span></h3><div class="chart-box"><canvas id="chH2"></canvas></div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Productividad (platos por persona activa, mes)</h3><div class="chart-box sm"><canvas id="chH3"></canvas></div></div>
    <div class="card"><h3>Marcas del mes <span class="hint">por pedidos</span></h3><div class="bars-h">${mk.map(x => `<div class="row"><span title="${esc(x.marca)}">${esc(x.marca)}</span><div class="track"><div class="fill" style="width:${x.pedidos / (mk[0]?.pedidos || 1) * 100}%;background:${C.act}"></div></div><b style="text-align:right">${pct(x.pedidos / totMk, 0)}</b></div>`).join('') || '<div class="muted">Sin ventas</div>'}</div></div>
  </div>
  <div class="card"><h3>Detalle mensual <button class="ghost" id="dlK">Descargar CSV</button></h3>${table(hist.slice().reverse(), 'tK', [['m', 'Mes', r => `${mlabel(r.m)}${r.parcial ? '<span class="badge p">parcial</span>' : ''}`], ['aut', 'Autorizada'], ['act', 'Activa'], ['req', 'Sugerida'], ['gapAct', 'Act − Sug', r => sgn(r.gapAct)], ['vac', 'Vacantes'], ['retiros', 'Retiros'], ['platos', 'Platos'], ['pedidos', 'Pedidos'], ['prodMes', 'Pl/pers.', r => fmt(r.prodMes)], ['ifv', 'IF', r => pct(r.ifv, 2)], ['extras_falta', 'HE falta pers.'], ['estado', 'Estado', r => chip(r.estado)]], false, true)}</div>`;
  $('#dlK').onclick = () => downloadCSV(`cocina_${kid}.csv`, hist, [['m', 'mes'], ['aut', 'autorizada'], ['act', 'activa'], ['req', 'sugerida'], ['gapAct', 'brecha'], ['vac', 'vacantes'], ['retiros', 'retiros'], ['platos', 'platos'], ['pedidos', 'pedidos'], [r => r.prodMes?.toFixed(1), 'platos_persona'], [r => r.ifv?.toFixed(4), 'if'], ['estado', 'estado']]);
  const lab = hist.map(h => mlabel(h.m));
  mkChart($('#chH1'), { type: 'line', data: { labels: lab, datasets: [
    { label: 'Autorizada', data: hist.map(h => h.aut), borderColor: C.aut, backgroundColor: C.aut, borderWidth: 2, pointRadius: 2, stepped: 'middle' },
    { label: 'Activa', data: hist.map(h => h.act), borderColor: C.act, backgroundColor: C.act, borderWidth: 2, pointRadius: 3 },
    { label: 'Sugerida', data: hist.map(h => h.req), borderColor: C.req, backgroundColor: C.req, borderWidth: 2, borderDash: [5, 4], pointRadius: 2 }] },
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
    const req = requerido(proj, model, c, target);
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
      <div class="f"><label>Modelo de planta sugerida</label><select id="sModel">${D.models.models.map(m => `<option value="${m.id}" ${model.id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <div class="f"><label>&nbsp;</label><button class="ghost" id="sReset">Restablecer ajustes por cocina</button></div>
      <div class="f"><label>&nbsp;</label><button id="sDl">Descargar escenario</button></div>
    </div>
    <div class="note" style="margin-top:8px">Base: ${mlabel(base)}${isPartial(c, base) ? ' (proyectado a mes completo)' : ''} → Proyección: <b>${mlabel(target)}</b>. Escenarios predefinidos: conservador +3 %, base +8 %, optimista +15 % sobre la base. Puedes fijar un crecimiento o una planta activa distinta por cocina en la tabla.</div>
  </div>
  <div class="grid g6">
    ${kpi('Platos proyectados', fmt(T(r => r.proj)), `Base ${fmt(T(r => r.platosBase))}`, C.vol)}
    ${kpi('Personas sugeridas', fmt(T(r => r.req)), `Actual ${fmt(T(r => r.reqBase))} · ${sgn(T(r => r.req) - T(r => r.reqBase))}`, C.req)}
    ${kpi('Personas activas', fmt(tAct), 'Con ajustes del escenario', C.act)}
    ${kpi('Planta autorizada', fmt(T(r => r.aut)), '', C.aut)}
    ${kpi('Déficit / exceso', `<span class="${tAct - tReqA < 0 ? 'neg' : 'pos'}">${sgn(tAct - tReqA)}</span>`, `${res.filter(r => r.gap < 0).length} cocinas en déficit`)}
    ${kpi('Productividad esperada', fmt(tAct ? sumN(res.filter(r => r.act), r => r.proj) / tAct : null), 'platos/persona/mes')}
  </div>
  <div class="card"><h3>Resultado por cocina <span class="hint">edita “Crec. %” o “Activa sim.” para ajustar una cocina</span></h3>
  <div class="tbl-wrap"><table><thead><tr><th class="l">Cocina</th><th class="l">Ciudad</th><th>Platos base</th><th>Crec. %</th><th>Platos proy.</th><th>Sug. actual</th><th>Sug. proy.</th><th>Δ sug.</th><th>Autorizada</th><th>Activa sim.</th><th>Act − Sug</th><th>Aut − Sug</th><th>Pl/pers. proy.</th></tr></thead>
  <tbody>${res.sort((a, b) => (a.gap ?? 99) - (b.gap ?? 99)).map(r => `<tr><td class="l"><b>${esc(r.k)}</b></td><td class="l">${esc(r.city)}</td><td>${fmt(r.platosBase)}</td>
    <td><input class="cell" type="number" step="0.5" data-g="${esc(r.k)}" value="${(r.g * 100).toFixed(1)}" style="${sim.perK[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td>${fmt(r.proj)}</td><td>${fmt(r.reqBase)}</td><td>${fmt(r.req)}</td><td>${sgn(r.req - r.reqBase)}</td><td>${fmt(r.aut)}</td>
    <td><input class="cell" type="number" step="1" data-a="${esc(r.k)}" value="${r.act ?? ''}" style="${sim.actOverride[r.k] != null ? 'border-color:#7A5BB5' : ''}"></td>
    <td class="${r.gap < 0 ? 'neg' : ''}">${sgn(r.gap)}</td><td>${sgn(r.gapAut)}</td><td>${fmt(r.prod)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card"><h3>Comparación de escenarios (mismo mes de proyección)</h3>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Escenario</th><th>Crecimiento</th><th>Platos</th><th>Sugeridas (${esc(model.id)})</th><th>Activas actuales</th><th>Brecha</th><th>Solicitud neta*</th></tr></thead><tbody>
    ${Object.entries(SCEN).map(([n, g]) => { const rq = sum(rows, r => requerido(r.platosEq * (1 + g), model, c, target)); const ac = sumN(rows, r => r.act); const rqA = sum(rows.filter(r => r.act != null), r => requerido(r.platosEq * (1 + g), model, c, target)); const need = sum(rows.filter(r => r.act != null), r => Math.max(0, requerido(r.platosEq * (1 + g), model, c, target) - r.act));
      return `<tr><td class="l">${n}</td><td>${pct(g, 0)}</td><td>${fmt(sum(rows, r => r.platosEq * (1 + g)))}</td><td>${fmt(rq)}</td><td>${fmt(ac)}</td><td class="${ac - rqA < 0 ? 'neg' : 'pos'}">${sgn(ac - rqA)}</td><td>${fmt(need)}</td></tr>`; }).join('')}
    </tbody></table></div><div class="note">*Solicitud neta = suma de déficits por cocina, sin compensar con excesos de otras cocinas (la redistribución se evalúa aparte).</div></div>`;

  $('#sScen').onchange = e => { sim.scenario = e.target.value; if (SCEN[sim.scenario] != null) sim.growth = SCEN[sim.scenario] * 100; viewSimulador(); };
  $('#sG').onchange = e => { sim.growth = +e.target.value; sim.scenario = 'personalizado'; viewSimulador(); };
  $('#sM').onchange = e => { sim.months = Math.max(1, +e.target.value); viewSimulador(); };
  $('#sModel').onchange = e => { sim.model = e.target.value; viewSimulador(); };
  $('#sReset').onclick = () => { sim.perK = {}; sim.actOverride = {}; viewSimulador(); };
  document.querySelectorAll('input[data-g]').forEach(i => i.onchange = () => { sim.perK[i.dataset.g] = +i.value; viewSimulador(); });
  document.querySelectorAll('input[data-a]').forEach(i => i.onchange = () => { sim.actOverride[i.dataset.a] = i.value === '' ? null : +i.value; viewSimulador(); });
  $('#sDl').onclick = () => downloadCSV(`escenario_${c}_${target}.csv`, res, [['k', 'kitchen_id'], ['city', 'ciudad'], [r => r.platosBase?.toFixed(0), 'platos_base'], [r => (r.g * 100).toFixed(1), 'crecimiento_pct'], [r => r.proj?.toFixed(0), 'platos_proyectados'], ['reqBase', 'sugeridas_actual'], ['req', 'sugeridas_proyectadas'], ['aut', 'autorizada'], ['act', 'activa_simulada'], ['gap', 'brecha_act_sug'], ['gapAut', 'brecha_aut_sug']]);
}

// ------------------------------------------------------------------ vista: metodología
function viewMetodologia() {
  renderFilters({});
  const ms = D.models.models, p = P3(), m = defaultMonth('MEX');
  const cal = D.calib || {};
  const ej = (() => { const c = 'MEX', x = 10000, hr = horasReq(x, c), hpp = horasProdPersona(c, m);
    return hr == null ? '' : `Ejemplo México (${mlabel(m)}): 10.000 platos → ${fmt(hr)} h productivas necesarias ÷ ${fmt(hpp, 1)} h por persona = ${fmt(hr / hpp, 2)} → <b>${requerido(x, M3(), c, m)} personas</b>.`; })();
  // ---- Explicación en lenguaje simple (con los parámetros y la calibración vigentes) ----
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
        <h4>¿Qué se incluye?</h4>
        <p>Solo <b>cocinas de delivery</b> y <b>centros de producción</b>. Puntos físicos, Cinnabon y eventos quedan fuera, según el Maestro de KPIs. Los centros de producción muestran su planta pero no tienen sugerida, porque no venden platos.</p>
      </div>
      <div>
        <h4>¿Cómo se obtiene la planta sugerida? En 4 pasos</h4>
        <ol class="pasos">
          <li><b>Medimos cuánto trabajo real hace cada cocina.</b> Tomamos las horas que marcó el equipo en Avatar y les quitamos lo que no es producción: ${p.alimentacion_h_turno} h de alimentación y ${p.no_productivo_min_dia} minutos diarios no productivos por turno. Lo que queda son las <i>horas productivas</i>.</li>
          <li><b>Aprendemos de las cocinas que operan bien.</b> Con los últimos ${p.calib_meses} meses vemos cuántas horas productivas necesitan las cocinas con buena calidad (IF por encima de la mediana) y sin presión de horas extra por falta de personal. Así el estándar refleja una cocina sana, no el promedio.</li>
          <li><b>Calculamos las horas que necesita cada cocina por su volumen.</b> Toda cocina necesita unas horas fijas (jefe, segundo, apertura, cierre) más unas horas por cada plato. Por eso las cocinas grandes son más eficientes por plato que las pequeñas.</li>
          <li><b>Convertimos horas en personas.</b> Dividimos esas horas entre lo que aporta una persona al mes según la jornada legal de su país, también sin los 30 minutos no productivos: hoy unas <b>${fmt(hppM, 0)} h en México</b> (48 h/semana) y <b>${fmt(hppC, 0)} h en Colombia</b> (42 h/semana desde julio 2026). Se redondea y ninguna cocina queda con menos de ${p.min_personas} personas. Las cocinas inactivas o con menos de ${fmt(p.platos_min_operacion)} platos en el mes no reciben sugerida (no tienen operación real).</li>
        </ol>
        ${ejH != null ? `<div class="ejemplo"><b>Ejemplo:</b> una cocina de México que hace <b>${fmt(ejP)} platos al mes</b> necesita unas <b>${fmt(ejH)} horas productivas</b>. Cada persona aporta ${fmt(hppM, 0)} h, entonces ${fmt(ejH)} ÷ ${fmt(hppM, 0)} = ${fmt(ejH / hppM, 1)} → <b>planta sugerida de ${requerido(ejP, M3(), 'MEX', m)} personas</b>.</div>` : ''}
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
          <li><b>El mes en curso se proyecta.</b> Si vamos en el día ${D.rows.find(r => r.parcial)?.dias_trans ?? '—'}, los platos se llevan a mes completo para no subestimar la planta.</li>
          <li><b>El modelo se recalibra solo cada mes</b> con datos nuevos; por eso la sugerida de una misma cocina puede moverse un poco entre meses.</li>
          <li><b>Perú tiene pocos datos</b> para calibrar: tómalo con más cautela.</li>
          <li>Los datos faltantes se muestran como “—”, nunca como cero. Los detalles de cada fuente están en <i>Calidad de datos</i>.</li>
        </ul>
      </div>
    </div>
  </div>
  <div class="section-title" style="margin-top:4px">Detalle técnico</div>`;
  $('#content').innerHTML = simple + `
  <div class="grid g2">
  <div class="card"><h3>Modelo 3 · Horas productivas <span class="hint">modelo por defecto</span></h3><div class="formula">1. Horas productivas reales = horas registradas en Avatar
                            − turnos × (${p.alimentacion_h_turno} h alimentación + ${p.no_productivo_min_dia} min no productivos)
2. Calibración por país (últimos ${p.calib_meses} meses completos):
   horas_productivas = a + b × platos_mes
   ajustada con cocinas de buen desempeño (IF ≥ mediana y
   % horas extra por falta de personal ≤ mediana)
3. Horas productivas por persona/mes =
   (jornada legal semanal − ${p.dias_semana} días × ${p.no_productivo_min_dia} min) × 52/12
4. Sugerida = máx(${p.min_personas}, REDONDEAR(horas necesarias × (1 + ${p.buffer_pct} %) ÷ horas por persona))</div>
  <p class="note">${ej}</p>
  <p class="note"><b>a</b> son las horas fijas de una cocina (jefe, segundo, apertura y cierre); <b>b</b> son las horas que agrega cada plato. Así el modelo refleja las economías de escala: las cocinas grandes producen más platos por hora.</p></div>
  <div class="card"><h3>Parámetros <span class="hint">recalculan toda la sesión</span></h3>
    <div class="grid g2">
      <div class="f"><label>Minutos no productivos por día</label><input type="number" id="p_np" min="0" max="120" step="5" value="${p.no_productivo_min_dia}"></div>
      <div class="f"><label>Alimentación por turno (h)</label><input type="number" id="p_al" min="0" max="2" step="0.25" value="${p.alimentacion_h_turno}"></div>
      <div class="f"><label>Días trabajados por semana</label><input type="number" id="p_ds" min="4" max="7" value="${p.dias_semana}"></div>
      <div class="f"><label>Mínimo de personas por cocina</label><input type="number" id="p_min" min="1" max="10" value="${p.min_personas}"></div>
      <div class="f"><label>Platos mínimos para tener sugerida</label><input type="number" id="p_pmo" min="0" max="3000" step="50" value="${p.platos_min_operacion}"></div>
      <div class="f"><label>Buffer ausentismo / rotación (%)</label><input type="number" id="p_buf" min="0" max="30" step="1" value="${p.buffer_pct}"></div>
      <div class="f"><label>Meses para calibrar</label><input type="number" id="p_cm" min="2" max="12" value="${p.calib_meses}"></div>
      <div class="f"><label>Tolerancia “adecuada” (personas)</label><input type="number" id="pTol" min="0" max="3" value="${S.params.tolerancia}"></div>
    </div>
    <h3 style="font-size:12px;margin-top:12px">Modelo por país</h3>
    ${Object.keys(COUNTRIES).map(c => `<div class="f" style="margin-bottom:6px"><label>${COUNTRIES[c]}</label><select data-mc="${c}">${ms.map(mm => `<option value="${mm.id}" ${modelFor(c).id === mm.id ? 'selected' : ''}>${esc(mm.name)}</option>`).join('')}</select></div>`).join('')}
    <p class="note">Para dejar un cambio fijo, edita <span class="mono">config/capacity_models.json</span> y haz push.</p></div>
  </div>
  <div class="card"><h3>Calibración vigente por país</h3><div class="tbl-wrap"><table><thead><tr><th class="l">País</th><th class="l">Meses</th><th>Cocina-mes usadas</th><th>Horas fijas (a)</th><th>Horas por plato (b)</th><th>Platos por hora marginal</th><th>Platos/h prod. (benchmark)</th><th>R²</th><th>Jornada ${mlabel(m)}</th><th>H prod. por persona</th></tr></thead>
    <tbody>${Object.keys(COUNTRIES).map(c => { const k = cal[c]; return k ? `<tr><td class="l">${COUNTRIES[c]}</td><td class="l">${mlabel(k.meses[0])} – ${mlabel(k.meses.slice(-1)[0])}</td><td>${k.n} de ${k.nTotal}</td><td>${fmt(k.a)}</td><td>${fmt(k.b, 4)}</td><td>${fmt(1 / k.b, 1)}</td><td>${fmt(k.pph, 2)}</td><td>${fmt(k.r2, 2)}</td><td>${jornadaSemanal(c, defaultMonth(c))} h</td><td>${fmt(horasProdPersona(c, defaultMonth(c)), 1)}</td></tr>` : `<tr><td class="l">${COUNTRIES[c]}</td><td colspan="9" class="l muted">Sin datos suficientes para calibrar</td></tr>`; }).join('')}</tbody></table></div>
    <p class="note">${p._doc_jornada || ''} El benchmark usa las cocinas que operan bien (calidad y sin presión de horas extra), por lo que la planta sugerida refleja cómo trabaja una cocina sana, no el promedio.</p></div>
  <div class="card"><h3>Otras fórmulas</h3><div class="formula">Platos del mes        = Σ unidades principales de pedidos Finalized (order_items)
Mes en curso         = platos / días transcurridos × días del mes
Brecha vs sugerida   = activa − sugerida      (negativo = déficit)
Cobertura de planta  = activa / autorizada
Platos/hora prod.    = platos / horas productivas reales
Platos/persona (mes) = platos_mes / activa
IF                   = 1 − Σ órdenes con queja / Σ órdenes</div></div>
  <div class="card"><h3>Modelos de referencia del Excel original</h3><div class="tbl-wrap"><table><thead><tr><th class="l">Modelo</th><th>Pendiente</th><th>Intercepto</th><th class="l">Origen</th></tr></thead>
    <tbody>${ms.filter(mm => mm.type !== 'horas').map(mm => `<tr><td class="l"><b>${esc(mm.name)}</b></td><td>${mm.slope}</td><td>${mm.intercept}</td><td class="l" style="white-space:normal;max-width:420px">${esc(mm.source)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="grid g2">
    <div class="card"><h3>Fuentes</h3><table><tbody>${Object.entries(D.meta.fuentes).map(([k, v]) => `<tr><td class="l">${k.replace('_', ' ')}</td><td class="l" style="white-space:normal">${esc(v)}</td></tr>`).join('')}</tbody></table>
      <p class="note">Datos generados: ${D.meta.generado} · Ventas hasta ${D.meta.corte_ventas}.</p></div>
    <div class="card"><h3>Buffers y On Time</h3><p class="note"><b>102 % / 105 %:</b> People autoriza personas adicionales por novedades (&lt; 102/105 %, incapacidad + 30 días, preventivos/litigios); no se suman a la planta autorizada. Si quieres que la planta sugerida ya incluya ausentismo, usa el parámetro “Buffer”.</p>
      <p class="note"><b>On Time:</b> no entra en el cálculo de la planta sugerida.</p></div>
  </div>`;
  const setP = (id, key, f = Number) => { $(id).onchange = e => { P3()[key] = f(e.target.value); calibrate(); viewMetodologia(); }; };
  setP('#p_np', 'no_productivo_min_dia'); setP('#p_al', 'alimentacion_h_turno'); setP('#p_ds', 'dias_semana');
  setP('#p_min', 'min_personas'); setP('#p_pmo', 'platos_min_operacion'); setP('#p_buf', 'buffer_pct'); setP('#p_cm', 'calib_meses');
  document.querySelectorAll('select[data-mc]').forEach(sel => sel.onchange = () => { S.params.modelo[sel.dataset.mc] = sel.value; });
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
const TITLES = { resumen: 'Resumen general', pais: 'Planta sugerida', cocina: 'Detalle por cocina', simulador: 'Simulador de planta', metodologia: 'Metodología', calidad: 'Calidad de datos' };
function go(view, country) {
  S.view = view; if (view === 'pais') { paisTab = 'planta'; S.paisSel = S.paisSel || S.country; }
  if (country) { S.country = country; S.city = ''; S.month = defaultMonth(country); }
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  render();
}
function render() {
  destroyCharts();
  const mc = S.view === 'pais' ? (S.paisSel || S.country) : S.country;
  if (!S.month || !months(mc).includes(S.month)) S.month = defaultMonth(mc);
  const pc = S.paisSel || S.country;
  $('#viewTitle').textContent = S.view === 'pais' ? 'Planta sugerida' : TITLES[S.view];
  $('#viewSub').textContent = S.view === 'pais' ? `${SW_NAMES[pc]} · ${mlabel(S.month)}${S.city ? ' · ' + S.city : ''} · Modelo: ${modelFor(pc === 'ALL' ? 'MEX' : pc).name}`
    : S.view === 'resumen' ? `${COUNTRIES[S.country]} · ${mlabel(S.month)}${S.city ? ' · ' + S.city : ''} · Modelo: ${modelFor(S.country).name}` : '';
  ({ resumen: viewResumen, pais: viewPais, cocina: viewCocina, simulador: viewSimulador, metodologia: viewMetodologia, calidad: viewCalidad })[S.view]();
}

async function loadData() {
  // 1) API en vivo (Redshift: ventas, IF, horas, Avatar; + autorizada de People); 2) respaldo estático si la API falla o no está configurada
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
  calibrate();
  S.month = defaultMonth(S.country);
  const live = d.meta.origen === 'redshift';
  $('#sideFoot').innerHTML = `<span style="color:${live ? '#5DD39E' : '#F1C40F'}">●</span> ${live ? 'En vivo · Redshift' : 'Respaldo estático'}<br>Ventas hasta ${d.meta.corte_ventas}<br>Actualizado ${String(d.meta.generado).replace('T', ' ')} UTC<br>Planta activa: Avatar · Autorizada: People`;
  if (!live) d.quality.unshift({ nivel: 'alta', pais: 'TODOS', msg: `La API no respondió (${d.meta.error_api || 'sin detalle'}); se muestran los datos estáticos del ${d.meta.corte_ventas}.` });
  document.querySelectorAll('#nav a').forEach(a => a.onclick = () => go(a.dataset.view, a.dataset.country));
  render();
}).catch(e => { $('#content').innerHTML = `<div class="card">No se pudieron cargar los datos: ${esc(e.message)}</div>`; });
