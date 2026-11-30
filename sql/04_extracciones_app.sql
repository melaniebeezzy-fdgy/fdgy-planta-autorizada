-- Consultas exactas usadas para generar data/raw/*.csv (ejecutar en Redshift y exportar a CSV con el mismo nombre).
-- Ajustar la fecha final al corte deseado (día anterior a la extracción).

-- data/raw/volumen.csv
SELECT o.country, o.order_month, o.kitchen_id,
       COUNT(DISTINCT o.id) pedidos, SUM(i.total_units) platos, COUNT(DISTINCT o.order_day) dias
FROM fdgy_views.orders_consolidado o
JOIN fdgy_views.order_items i ON i.order_id = o.id AND i.type = 'principal'
WHERE o.order_state = 'Finalized' AND o.order_month >= '2025-10-01' AND o.order_day < '2026-11-26'
  AND i.created_at >= '2025-09-25'
GROUP BY 1, 2, 3;

-- data/raw/if.csv
SELECT country, DATE_TRUNC('month', order_date)::date m, kitchen_id, COUNT(*) ordenes, SUM(is_infull) quejas, MAX(order_date) ultimo,
       COUNT(provider_waiting_time) ot_base, SUM(is_waiting_time) ot_tarde   -- On Time (WTS): solo Rappi/Uber/DiDi
FROM fdgy_views.ontime_infull_order
WHERE order_date >= '2025-10-01' AND order_date < '2026-11-26' AND country IN ('MEX','COL','PER')
GROUP BY 1, 2, 3;

-- data/raw/turnos.csv
SELECT country, DATE_TRUNC('month', local_start_time)::date m, kitchen_id, COUNT(*) turnos, SUM(hours) horas, SUM(total_extras) extras,
       SUM(CASE WHEN reason = 'LACK_OF_STAFF' THEN total_extras ELSE 0 END) extras_falta
FROM fdgy_views.shifts
WHERE local_start_time >= '2025-10-01' AND local_start_time < '2026-11-26' AND end_time IS NOT NULL AND closed_by_system IS NOT TRUE
  AND kitchen_id NOT LIKE 'user_work_group%' AND country IN ('MEX','COL','PER')
GROUP BY 1, 2, 3;

-- data/raw/canal.csv
SELECT o.country, o.order_month, o.provider_new_name canal, COUNT(DISTINCT o.id) pedidos, SUM(i.total_units) platos
FROM fdgy_views.orders_consolidado o
JOIN fdgy_views.order_items i ON i.order_id = o.id AND i.type = 'principal'
WHERE o.order_state = 'Finalized' AND o.order_month >= '2025-10-01' AND o.order_day < '2026-11-26' AND i.created_at >= '2025-09-25'
GROUP BY 1, 2, 3;

-- data/raw/marca.csv
SELECT country, order_month, kitchen_id, brand, COUNT(*) pedidos, SUM(gmv) gmv
FROM fdgy_views.orders_consolidado
WHERE order_state = 'Finalized' AND order_month >= '2025-10-01' AND order_day < '2026-11-26' AND country IN ('MEX','COL','PER')
GROUP BY 1, 2, 3, 4;

-- data/raw/kitchens.csv
SELECT kitchen_id, name, country, city, type, status, tier
FROM fdgy_views.kitchens
WHERE country IN ('MEX','COL','PER')
  AND (status = 'ACTIVE' OR kitchen_id IN (SELECT DISTINCT kitchen_id FROM fdgy_views.orders_consolidado WHERE order_month >= '2025-10-01'));

-- data/raw/autorizada_avatar_col_per.csv
SELECT country, kitchen_id, area_name,
       SUM(CASE WHEN classification = 'AUTHORIZE_STAFF' THEN quantity ELSE 0 END) planta_autorizada,
       SUM(CASE WHEN classification = '_102' THEN quantity ELSE 0 END) planta_102,
       MAX(source_updatedat)::date ultima_modificacion
FROM fdgy_views.authorized_staff
WHERE status = 'ACTIVE' AND country IN ('COL','PER')
GROUP BY 1, 2, 3;

-- data/raw/avatar_activos.csv  (la API genera la lista de meses; aquí ejemplo con 2 meses)
SELECT u.country, c.m, u.kitchen_id, COUNT(*) AS activos
FROM (SELECT '2026-10-01'::date AS m, '2026-10-31'::date AS corte
      UNION ALL SELECT '2026-11-01'::date, '2026-11-26'::date) c
JOIN fdgy_views.avatar_users u ON u.start_date <= c.corte AND (u.termination_date IS NULL OR u.termination_date > c.corte)
WHERE u.country IN ('MEX','COL','PER') AND u.area IN ('COCINA','PUNTO FÍSICO','CENTRO DE PRODUCCIÓN') AND COALESCE(u.kitchen_id, '') <> ''
GROUP BY 1, 2, 3;

-- data/raw/avatar_retiros.csv
SELECT country, DATE_TRUNC('month', termination_date)::date AS m, kitchen_id,
       COUNT(*) AS retiros, SUM(CASE WHEN termination_type = 'VOLUNTARY' THEN 1 ELSE 0 END) AS ret_vol
FROM fdgy_views.avatar_users
WHERE termination_date >= '2025-10-01' AND termination_date < '2026-11-27'
  AND country IN ('MEX','COL','PER') AND area IN ('COCINA','PUNTO FÍSICO','CENTRO DE PRODUCCIÓN') AND COALESCE(kitchen_id, '') <> ''
GROUP BY 1, 2, 3;
