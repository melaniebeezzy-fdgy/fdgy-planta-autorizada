/**
 * Consultas a Redshift. Todas agregan en SQL: el frontend nunca recibe filas de órdenes.
 * Esquema y compañía configurables por variables de entorno:
 *   WAREHOUSE_SCHEMA  (default fdgy_views)
 *   WAREHOUSE_COMPANY (default fdgy; vacío = sin filtro de company_id)
 */
'use strict';

const SCHEMA = (process.env.WAREHOUSE_SCHEMA || 'fdgy_views').replace(/[^a-zA-Z0-9_]/g, '');
const COMPANY = (process.env.WAREHOUSE_COMPANY ?? 'fdgy').replace(/[^a-zA-Z0-9_-]/g, '');
const T = v => `${SCHEMA}.${v}`;
const co = a => COMPANY ? ` AND ${a ? a + '.' : ''}company_id = '${COMPANY}'` : '';
const COUNTRIES = `('MEX','COL','PER')`;
const AREAS = `('COCINA','PUNTO FÍSICO','CENTRO DE PRODUCCIÓN')`;   // áreas operativas de avatar_users

/** desde: 'YYYY-MM-01' (inicio de la ventana); hasta: 'YYYY-MM-DD' exclusivo (hoy). Validados antes de interpolar. */
function queries(desde, hasta) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) throw new Error('fechas inválidas');
  const itemsDesde = `DATEADD(day, -7, '${desde}'::date)`;
  return {
    kitchens: `
      SELECT kitchen_id, name, country, city, type, status, tier
      FROM ${T('kitchens')}
      WHERE country IN ${COUNTRIES}${co()}
        AND (status = 'ACTIVE' OR kitchen_id IN (
             SELECT DISTINCT kitchen_id FROM ${T('orders_consolidado')} WHERE order_month >= '${desde}'${co()}))`,

    volumen: `
      SELECT o.country, o.order_month, o.kitchen_id,
             COUNT(DISTINCT o.id) AS pedidos, SUM(i.total_units) AS platos, COUNT(DISTINCT o.order_day) AS dias
      FROM ${T('orders_consolidado')} o
      JOIN ${T('order_items')} i ON i.order_id = o.id AND i.type = 'principal'${co('i')}
      WHERE o.order_state = 'Finalized' AND o.country IN ${COUNTRIES}
        AND o.order_month >= '${desde}' AND o.order_day < '${hasta}'
        AND i.created_at >= ${itemsDesde}${co('o')}
      GROUP BY 1, 2, 3`,

    if: `
      SELECT country, DATE_TRUNC('month', order_date)::date AS m, kitchen_id,
             COUNT(*) AS ordenes, SUM(is_infull) AS quejas,
             COUNT(provider_waiting_time) AS ot_base, SUM(is_waiting_time) AS ot_tarde
      FROM ${T('ontime_infull_order')}
      WHERE order_date >= '${desde}' AND order_date < '${hasta}' AND country IN ${COUNTRIES}${co()}
      GROUP BY 1, 2, 3`,

    turnos: `
      SELECT country, DATE_TRUNC('month', local_start_time)::date AS m, kitchen_id,
             COUNT(*) AS turnos, SUM(hours) AS horas, SUM(total_extras) AS extras,
             SUM(CASE WHEN reason = 'LACK_OF_STAFF' THEN total_extras ELSE 0 END) AS extras_falta
      FROM ${T('shifts')}
      WHERE local_start_time >= '${desde}' AND local_start_time < '${hasta}'
        AND end_time IS NOT NULL AND closed_by_system IS NOT TRUE
        AND kitchen_id NOT LIKE 'user_work_group%' AND country IN ${COUNTRIES}${co()}
      GROUP BY 1, 2, 3`,

    canal: `
      SELECT o.country, o.order_month, o.provider_new_name AS canal,
             COUNT(DISTINCT o.id) AS pedidos, SUM(i.total_units) AS platos
      FROM ${T('orders_consolidado')} o
      JOIN ${T('order_items')} i ON i.order_id = o.id AND i.type = 'principal'${co('i')}
      WHERE o.order_state = 'Finalized' AND o.country IN ${COUNTRIES}
        AND o.order_month >= '${desde}' AND o.order_day < '${hasta}'
        AND i.created_at >= ${itemsDesde}${co('o')}
      GROUP BY 1, 2, 3`,

    marca_c: `
      SELECT country, order_month, brand, COUNT(*) AS pedidos, SUM(gmv) AS gmv
      FROM ${T('orders_consolidado')}
      WHERE order_state = 'Finalized' AND country IN ${COUNTRIES}
        AND order_month >= '${desde}' AND order_day < '${hasta}'${co()}
      GROUP BY 1, 2, 3`,

    // top 8 marcas por cocina-mes + GMV total de la cocina en el mes
    marca_k: `
      SELECT country, order_month, kitchen_id, brand, pedidos, gmv_k FROM (
        SELECT country, order_month, kitchen_id, brand, COUNT(*) AS pedidos,
               SUM(SUM(gmv)) OVER (PARTITION BY country, order_month, kitchen_id) AS gmv_k,
               ROW_NUMBER() OVER (PARTITION BY country, order_month, kitchen_id ORDER BY COUNT(*) DESC) AS rn
        FROM ${T('orders_consolidado')}
        WHERE order_state = 'Finalized' AND country IN ${COUNTRIES}
          AND order_month >= '${desde}' AND order_day < '${hasta}'${co()}
        GROUP BY 1, 2, 3, 4) t
      WHERE rn <= 8`,

    autorizada: `
      SELECT country, kitchen_id, area_name,
             SUM(CASE WHEN classification = 'AUTHORIZE_STAFF' THEN quantity ELSE 0 END) AS planta_autorizada,
             SUM(CASE WHEN classification = '_102' THEN quantity ELSE 0 END) AS planta_102,
             MAX(source_updatedat)::date AS ultima_modificacion
      FROM ${T('authorized_staff')}
      WHERE status = 'ACTIVE' AND country IN ${COUNTRIES}${co()}
      GROUP BY 1, 2, 3`,

    // Planta activa (Avatar): personas con contrato vigente al cierre de cada mes (o a hoy en el mes en curso)
    activos: (() => {
      const meses = []; let d = new Date(desde + 'T00:00:00Z'); const fin = new Date(hasta + 'T00:00:00Z');
      while (d < fin) { meses.push(d.toISOString().slice(0, 10)); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
      const ayer = new Date(fin.getTime() - 864e5).toISOString().slice(0, 10);
      const sel = meses.map(m => {
        const y = +m.slice(0, 4), mo = +m.slice(5, 7); const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
        return `SELECT '${m}'::date AS m, '${last < ayer ? last : ayer}'::date AS corte`; }).join(' UNION ALL ');
      return `
      SELECT u.country, c.m, u.kitchen_id, COUNT(*) AS activos
      FROM (${sel}) c
      JOIN ${T('avatar_users')} u ON u.start_date <= c.corte AND (u.termination_date IS NULL OR u.termination_date > c.corte)
      WHERE u.country IN ${COUNTRIES} AND u.area IN ${AREAS} AND COALESCE(u.kitchen_id, '') <> ''${co('u')}
      GROUP BY 1, 2, 3`; })(),

    // Retiros (Avatar) por mes de retiro
    retiros: `
      SELECT country, DATE_TRUNC('month', termination_date)::date AS m, kitchen_id,
             COUNT(*) AS retiros, SUM(CASE WHEN termination_type = 'VOLUNTARY' THEN 1 ELSE 0 END) AS ret_vol
      FROM ${T('avatar_users')}
      WHERE termination_date >= '${desde}' AND termination_date < '${hasta}'
        AND country IN ${COUNTRIES} AND area IN ${AREAS} AND COALESCE(kitchen_id, '') <> ''${co()}
      GROUP BY 1, 2, 3`,

    corte: `SELECT MAX(order_day) AS corte FROM ${T('orders_consolidado')} WHERE order_day < '${hasta}' AND order_state = 'Finalized'${co()}`,
  };
}

module.exports = { queries, SCHEMA, COMPANY };
