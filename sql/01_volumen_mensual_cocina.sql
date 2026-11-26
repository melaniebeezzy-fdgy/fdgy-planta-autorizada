-- Volumen mensual por cocina (platos, pedidos, ventas), parametrizado por país y rango de meses.
-- Validado 26-nov-2026 contra "3. Platos x Cocina" y "4. Platos x cocina simulación" del Excel:
--   incluyendo canceladas = 0,00 % de diferencia (Polanco mar 1-24: 20.586).
--   platos_terminados (solo Finalized) ≈ -0,5 % a -0,8 % vs Excel.
-- Parámetros: :country ('MEX'|'COL'|'PER'), :month_from, :month_to (primer día del mes)
SELECT
    o.country,
    o.order_month                                   AS period,
    o.kitchen_id,
    COUNT(DISTINCT CASE WHEN o.order_state = 'Finalized' THEN o.id END)            AS pedidos,
    SUM(CASE WHEN o.order_state = 'Finalized' THEN i.total_units END)              AS platos_terminados,
    SUM(i.total_units)                                                              AS platos_excel_compat,  -- incluye canceladas (= Superset 588)
    COUNT(DISTINCT CASE WHEN o.order_state = 'Finalized' THEN o.order_day END)     AS dias_con_venta,
    MIN(o.order_day)                                                                AS primer_dia,
    MAX(o.order_day)                                                                AS ultimo_dia
FROM fdgy_views.orders_consolidado o
JOIN fdgy_views.order_items i
  ON i.order_id = o.id
 AND i.type = 'principal'
WHERE o.country = :country
  AND o.order_month BETWEEN :month_from AND :month_to
  AND i.created_at >= DATEADD(day, -7, :month_from)   -- poda de la ventana de order_items
GROUP BY 1, 2, 3;

-- Ventas (GMV) sin duplicar por ítems: calcular aparte
-- SELECT country, order_month, kitchen_id, SUM(gmv) gmv, SUM(gross_sales) gross_sales
-- FROM fdgy_views.orders_consolidado
-- WHERE country = :country AND order_state = 'Finalized' AND order_month BETWEEN :month_from AND :month_to
-- GROUP BY 1,2,3;
