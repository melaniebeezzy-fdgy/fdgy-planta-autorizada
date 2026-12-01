/**
 * Consultas a Redshift. Todas agregan en SQL: el frontend nunca recibe filas de órdenes.
 * Esquema y compañía configurables por variables de entorno:
 *   WAREHOUSE_SCHEMA  (default fdgy_views)
 *   WAREHOUSE_COMPANY (default fdgy; vacío = sin filtro de company_id)
 */
'use strict';

const SCHEMA = (process.env.WAREHOUSE_SCHEMA || 'fdgy_views').replace(/[^a-zA-Z0-9_]/g, '');
const COMPANY = (process.env.WAREHOUSE_COMPANY ?? 'fdgy').replace(/[^a-zA-Z0-9_-]/g, '');
const SPLITS = require('../config/kitchen_splits.json');
const T = v => `${SCHEMA}.${v}`;
const co = a => COMPANY ? ` AND ${a ? a + '.' : ''}company_id = '${COMPANY}'` : '';
const COUNTRIES = `('MEX','COL','PER')`;
const AREAS = `('COCINA','PUNTO FÍSICO','CENTRO DE PRODUCCIÓN')`;   // áreas operativas de avatar_users

/**
 * Tiempos estándar por marca (cocción + empaque). Una orden cuenta solo si su registro es confiable:
 *  - cocción >= MIN_COOK min y empaque >= MIN_PACK min (por debajo = el cocinero no marcó el paso);
 *  - dentro de [Q1 − K·IQR, Q3 + K·IQR] de su país y marca, por separado para cocción y empaque.
 */
/** Franjas del día: AM = antes de FRANJA_CORTE_H (hora local), PM = desde esa hora. Franja del `time_slot` del warehouse (15h). */
const FRANJA_CORTE_H = 15;
const TIEMPOS = { meses: 3, min_cook: 1, min_pack: 0.25, iqr_k: 1.5 };
const addM = (ymd, n) => { const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 10); };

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

    // Platos por cocina-mes en 14 franjas (lun AM, lun PM, mar AM … dom PM) y nº de días con venta en cada una. Formato compacto: 'a|b|…'
    franjas: `
      WITH g AS (SELECT 1 AS ix, 'monday' AS dow, 'AM' AS tn UNION ALL SELECT 2,'monday','PM' UNION ALL SELECT 3,'tuesday','AM' UNION ALL SELECT 4,'tuesday','PM'
        UNION ALL SELECT 5,'wednesday','AM' UNION ALL SELECT 6,'wednesday','PM' UNION ALL SELECT 7,'thursday','AM' UNION ALL SELECT 8,'thursday','PM'
        UNION ALL SELECT 9,'friday','AM' UNION ALL SELECT 10,'friday','PM' UNION ALL SELECT 11,'saturday','AM' UNION ALL SELECT 12,'saturday','PM'
        UNION ALL SELECT 13,'sunday','AM' UNION ALL SELECT 14,'sunday','PM'),
      s AS (
        SELECT o.country, o.order_month, o.kitchen_id, TRIM(o.order_day_name) AS dow, CASE WHEN o.order_hour < ${FRANJA_CORTE_H} THEN 'AM' ELSE 'PM' END AS tn,
               COUNT(DISTINCT o.order_day) AS dias, SUM(i.total_units) AS platos
        FROM ${T('orders_consolidado')} o
        JOIN ${T('order_items')} i ON i.order_id = o.id AND i.type = 'principal'${co('i')}
        WHERE o.order_state = 'Finalized' AND o.country IN ${COUNTRIES}
          AND o.order_month >= '${desde}' AND o.order_day < '${hasta}'
          AND i.created_at >= ${itemsDesde}${co('o')}
        GROUP BY 1, 2, 3, 4, 5),
      km AS (SELECT DISTINCT country, order_month, kitchen_id FROM s)
      SELECT km.country, km.order_month, km.kitchen_id,
             LISTAGG(COALESCE(s.platos, 0)::varchar, '|') WITHIN GROUP (ORDER BY g.ix) AS p,
             LISTAGG(COALESCE(s.dias, 0)::varchar, '|') WITHIN GROUP (ORDER BY g.ix) AS d
      FROM km CROSS JOIN g
      LEFT JOIN s ON s.country = km.country AND s.order_month = km.order_month AND s.kitchen_id = km.kitchen_id AND s.dow = g.dow AND s.tn = g.tn
      GROUP BY 1, 2, 3`,

    // Horas trabajadas por cocina (Colombia) en horario nocturno (19:00–06:00, Ley 2466/2025) y en domingo/festivo: últimos TIEMPOS.meses meses completos
    recargos: (() => {
      const tHasta = hasta.slice(0, 7) + '-01', tDesde = addM(tHasta, -TIEMPOS.meses);
      return `
      WITH t AS (SELECT kitchen_id, local_start_time AS s, local_end_time AS e, is_holiday, DATEDIFF(minute, local_start_time, local_end_time) / 60.0 AS dur
        FROM ${T('shifts')}
        WHERE country = 'COL' AND end_time IS NOT NULL AND closed_by_system IS NOT TRUE AND kitchen_id NOT LIKE 'user_work_group%'
          AND local_start_time >= '${tDesde}' AND local_start_time < '${tHasta}' AND DATEDIFF(minute, local_start_time, local_end_time) BETWEEN 120 AND 840${co()}),
      n AS (SELECT kitchen_id, s, dur, is_holiday,
        GREATEST(0, DATEDIFF(minute, GREATEST(s, DATEADD(hour, 19, DATE_TRUNC('day', s))), LEAST(e, DATEADD(hour, 30, DATE_TRUNC('day', s))))) / 60.0 AS n1,
        GREATEST(0, DATEDIFF(minute, GREATEST(s, DATE_TRUNC('day', s)), LEAST(e, DATEADD(hour, 6, DATE_TRUNC('day', s))))) / 60.0 AS n0 FROM t)
      SELECT kitchen_id, COUNT(*) AS turnos, ROUND(SUM(dur), 1) AS horas, ROUND(SUM(n1 + n0), 1) AS h_noche,
        ROUND(SUM(CASE WHEN is_holiday OR EXTRACT(dow FROM s) = 0 THEN dur ELSE 0 END), 1) AS h_dom_fest
      FROM n GROUP BY 1`; })(),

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

    // Planta activa del equipo de sushi (cargos de Avatar) en las cocinas con dos equipos (config/kitchen_splits.json)
    activos_split: (() => {
      const ids = Object.keys(SPLITS).filter(k => !k.startsWith('_')), sush = ids.map(k => SPLITS[k].sushi.cargos.map(c => c.replace(/[^A-Za-z0-9 ÁÉÍÓÚÑáéíóúñ]/g, ''))).flat();
      if (!ids.length) return `SELECT 'x'::varchar AS country, '2000-01-01'::date AS m, 'x'::varchar AS kitchen_id, 0 AS activos_sushi WHERE 1 = 0`;
      const meses = []; let d = new Date(desde + 'T00:00:00Z'); const fin = new Date(hasta + 'T00:00:00Z');
      while (d < fin) { meses.push(d.toISOString().slice(0, 10)); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
      const ayer = new Date(fin.getTime() - 864e5).toISOString().slice(0, 10);
      const sel = meses.map(m => {
        const y = +m.slice(0, 4), mo = +m.slice(5, 7); const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
        return `SELECT '${m}'::date AS m, '${last < ayer ? last : ayer}'::date AS corte`; }).join(' UNION ALL ');
      const inK = ids.map(k => `'${k.replace(/'/g, '')}'`).join(',');
      const cargo = sush.map(c => `u.position ILIKE '${c}%'`).join(' OR ');
      return `
      SELECT u.country, c.m, u.kitchen_id, COUNT(*) AS activos_total, SUM(CASE WHEN ${cargo} THEN 1 ELSE 0 END) AS activos_sushi
      FROM (${sel}) c
      JOIN ${T('avatar_users')} u ON u.start_date <= c.corte AND (u.termination_date IS NULL OR u.termination_date > c.corte)
      WHERE u.country IN ${COUNTRIES} AND u.area IN ${AREAS} AND u.kitchen_id IN (${inK})${co('u')}
      GROUP BY 1, 2, 3`; })(),

    // Retiros (Avatar) por mes de retiro
    retiros: `
      SELECT country, DATE_TRUNC('month', termination_date)::date AS m, kitchen_id,
             COUNT(*) AS retiros, SUM(CASE WHEN termination_type = 'VOLUNTARY' THEN 1 ELSE 0 END) AS ret_vol
      FROM ${T('avatar_users')}
      WHERE termination_date >= '${desde}' AND termination_date < '${hasta}'
        AND country IN ${COUNTRIES} AND area IN ${AREAS} AND COALESCE(kitchen_id, '') <> ''${co()}
      GROUP BY 1, 2, 3`,

    // Platos por cocina, mes y marca (para ponderar el volumen por el tiempo estándar de cada marca)
    platos_marca: `
      SELECT o.country, o.order_month AS m, o.kitchen_id, o.brand, SUM(i.total_units) AS platos
      FROM ${T('orders_consolidado')} o
      JOIN ${T('order_items')} i ON i.order_id = o.id AND i.type = 'principal'${co('i')}
      WHERE o.order_state = 'Finalized' AND o.country IN ${COUNTRIES}
        AND o.order_month >= '${desde}' AND o.order_day < '${hasta}'
        AND i.created_at >= ${itemsDesde}${co('o')}
      GROUP BY 1, 2, 3, 4`,

    // Tiempos de cocción y empaque por marca: últimos TIEMPOS.meses meses completos, sin órdenes atípicas
    tiempos_marca: (() => {
      const tHasta = hasta.slice(0, 7) + '-01', tDesde = addM(tHasta, -TIEMPOS.meses), k = TIEMPOS.iqr_k;
      return `
      WITH o AS (
        SELECT o.id, o.country, o.brand, o.minutes_cooking_to_packing AS c, o.minutes_packing_to_waiting_for_delivery AS p, SUM(i.total_units) AS pl
        FROM ${T('orders_consolidado')} o
        JOIN ${T('order_items')} i ON i.order_id = o.id AND i.type = 'principal'${co('i')}
        WHERE o.order_state = 'Finalized' AND o.country IN ${COUNTRIES}
          AND o.order_month >= '${tDesde}' AND o.order_month < '${tHasta}'
          AND i.created_at >= DATEADD(day, -7, '${tDesde}'::date)
          AND o.minutes_cooking_to_packing IS NOT NULL AND o.minutes_packing_to_waiting_for_delivery IS NOT NULL${co('o')}
        GROUP BY 1, 2, 3, 4, 5),
      q AS (
        SELECT *, PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY c) OVER (PARTITION BY country, brand) AS c1,
                  PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY c) OVER (PARTITION BY country, brand) AS c3,
                  PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY p) OVER (PARTITION BY country, brand) AS p1,
                  PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY p) OVER (PARTITION BY country, brand) AS p3
        FROM o),
      f AS (
        SELECT *, CASE WHEN c >= ${TIEMPOS.min_cook} AND p >= ${TIEMPOS.min_pack}
                        AND c BETWEEN c1 - ${k} * (c3 - c1) AND c3 + ${k} * (c3 - c1)
                        AND p BETWEEN p1 - ${k} * (p3 - p1) AND p3 + ${k} * (p3 - p1) THEN 1 ELSE 0 END AS ok
        FROM q)
      SELECT country, brand, COUNT(*) AS ordenes, SUM(ok) AS ordenes_ok,
             SUM(CASE WHEN ok = 1 THEN pl END) AS platos_ok,
             SUM(CASE WHEN ok = 1 THEN c END) AS min_cook, SUM(CASE WHEN ok = 1 THEN p END) AS min_pack,
             '${tDesde}' AS desde, '${tHasta}' AS hasta
      FROM f GROUP BY 1, 2`; })(),

    corte: `SELECT MAX(order_day) AS corte FROM ${T('orders_consolidado')} WHERE order_day < '${hasta}' AND order_state = 'Finalized'${co()}`,
  };
}

module.exports = { queries, SCHEMA, COMPANY, TIEMPOS, FRANJA_CORTE_H };
