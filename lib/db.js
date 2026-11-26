/**
 * Conexión a Redshift (solo backend). Acepta:
 *   WAREHOUSE_URL = postgres://user:pass@host:5439/data-prod-co
 *   o WAREHOUSE_HOST, WAREHOUSE_PORT (5439), WAREHOUSE_DATABASE, WAREHOUSE_USER, WAREHOUSE_PASSWORD
 */
'use strict';
const { Pool, types } = require('pg');

// Fechas como texto 'YYYY-MM-DD' (no objetos Date) y numéricos como número
types.setTypeParser(1082, v => v);                    // date
types.setTypeParser(1114, v => v);                    // timestamp
types.setTypeParser(20, v => (v == null ? null : Number(v)));   // bigint
types.setTypeParser(1700, v => (v == null ? null : Number(v))); // numeric

function config() {
  const e = process.env;
  const base = { ssl: { rejectUnauthorized: false }, max: 4, idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000, statement_timeout: 120000, query_timeout: 120000 };
  if (e.WAREHOUSE_URL) return { ...base, connectionString: e.WAREHOUSE_URL, _mode: 'url' };
  const missing = ['WAREHOUSE_HOST', 'WAREHOUSE_DATABASE', 'WAREHOUSE_USER', 'WAREHOUSE_PASSWORD'].filter(k => !e[k]);
  if (missing.length) throw new Error('Faltan variables de entorno: ' + missing.join(', '));
  return { ...base, host: e.WAREHOUSE_HOST, port: Number(e.WAREHOUSE_PORT || 5439), database: e.WAREHOUSE_DATABASE,
    user: e.WAREHOUSE_USER, password: e.WAREHOUSE_PASSWORD, _mode: 'componentes' };
}

let pool = null;
function getPool() {
  if (!pool) { const { _mode, ...cfg } = config(); pool = new Pool(cfg); pool.on('error', () => { pool = null; }); }
  return pool;
}
function mode() { try { return config()._mode; } catch (e) { return 'sin configurar'; } }

async function run(sql) { const r = await getPool().query(sql); return r.rows; }

module.exports = { run, mode };
