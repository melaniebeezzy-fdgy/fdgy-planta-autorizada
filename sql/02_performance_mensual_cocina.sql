-- IF mensual por cocina. Validado exacto contra "2. IF diario" (Polanco 12-feb-2026: 456 órdenes, 10 quejas, IF 0,97807).
-- IF = 1 - Σ is_infull / Σ órdenes (todas las órdenes de ontime_infull_order, todas las plataformas).
-- ON TIME: PENDIENTE. La definición de la saved query 606 de Atlas no se pudo reproducir.
--          Se dejan candidatos para validar con la definición oficial.
SELECT
    country,
    DATE_TRUNC('month', order_date)::date        AS period,
    kitchen_id,
    COUNT(*)                                     AS ordenes,
    SUM(is_infull)                               AS quejas,
    1 - SUM(is_infull)::float / NULLIF(COUNT(*), 0)          AS if_pct,
    -- candidato OT (solo Rappi/Uber/DiDi): 1 - órdenes WTS / órdenes con dato
    SUM(is_waiting_time)                         AS ordenes_wts,
    COUNT(provider_waiting_time)                 AS ordenes_con_dato_wts,
    MAX(order_date)                              AS ultimo_dia
FROM fdgy_views.ontime_infull_order
WHERE country = :country
  AND order_date BETWEEN :date_from AND :date_to
GROUP BY 1, 2, 3;
-- Nota: los últimos ~3 días tienen reviews incompletos -> marcar el mes en curso como parcial.
