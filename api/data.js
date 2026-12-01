/**
 * GET /api/data  -> datos del aplicativo: Redshift en vivo + planta de People (data/people.json).
 * Caché: 1 h en memoria de la función y en el CDN de Vercel (stale-while-revalidate 24 h).
 */
'use strict';
const { run } = require('../lib/db');
const { queries, TIEMPOS, FRANJA_CORTE_H } = require('../lib/queries');
const { buildData } = require('../lib/build');
const people = require('../data/people.json');
const models = require('../config/capacity_models.json');
const master = require('../data/kitchen_master.json');

const TTL = 60 * 60 * 1000;
let cache = { at: 0, data: null, pending: null };

function ventana() {
  const tz = process.env.APP_TZ || 'America/Bogota';
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()); // YYYY-MM-DD
  const y = +hoy.slice(0, 4), m = +hoy.slice(5, 7);
  const meses = Number(process.env.APP_MESES || 13);
  const d = new Date(Date.UTC(y, m - 1 - meses, 1));
  const desde = process.env.APP_DESDE || d.toISOString().slice(0, 10);
  return { desde, hasta: hoy };
}

async function load() {
  const { desde, hasta } = ventana();
  const Q = queries(desde, hasta);
  const t0 = Date.now();
  const names = ['kitchens', 'volumen', 'if', 'turnos', 'canal', 'marca_c', 'marca_k', 'autorizada', 'activos', 'activos_split', 'franjas', 'recargos', 'retiros', 'platos_marca', 'tiempos_marca', 'corte'];
  const results = await Promise.all(names.map(n => run(Q[n])));
  const raw = Object.fromEntries(names.map((n, i) => [n, results[i]]));
  const corte = String(raw.corte[0]?.corte || hasta).slice(0, 10);
  return buildData(raw, people, models, corte, { origen: 'redshift', ventana: { desde, hasta }, consulta_ms: Date.now() - t0, tiempos_cfg: TIEMPOS, franja_corte_h: FRANJA_CORTE_H }, master);
}

module.exports = async (req, res) => {
  try {
    const fresh = Date.now() - cache.at < TTL && cache.data;
    if (!fresh) {
      cache.pending = cache.pending || load().then(d => { cache = { at: Date.now(), data: d, pending: null }; return d; })
        .catch(e => { cache.pending = null; throw e; });
      await cache.pending;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).send(JSON.stringify(cache.data));
  } catch (e) {
    console.error('api/data', e);
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: 'No se pudo leer el warehouse', detalle: String(e.message || e).replace(/postgres:\/\/[^@]+@/g, 'postgres://***@') });
  }
};
