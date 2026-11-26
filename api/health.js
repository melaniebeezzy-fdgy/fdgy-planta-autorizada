/** GET /api/health -> verifica la conexión a Redshift sin exponer credenciales. */
'use strict';
const { run, mode } = require('../lib/db');
const { SCHEMA, COMPANY } = require('../lib/queries');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const t0 = Date.now();
  try {
    const r = await run(`SELECT MAX(order_day) AS ultimo_dia FROM ${SCHEMA}.orders_consolidado WHERE order_day >= CURRENT_DATE - 7${COMPANY ? ` AND company_id = '${COMPANY}'` : ''}`);
    res.status(200).json({ ok: true, conexion: mode(), esquema: SCHEMA, compania: COMPANY || null, ultimo_dia_ventas: r[0]?.ultimo_dia, ms: Date.now() - t0 });
  } catch (e) {
    res.status(500).json({ ok: false, conexion: mode(), error: String(e.message || e).replace(/postgres:\/\/[^@]+@/g, 'postgres://***@') });
  }
};
