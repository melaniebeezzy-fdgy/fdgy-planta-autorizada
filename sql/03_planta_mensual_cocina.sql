-- 3a. Planta autorizada VIGENTE (sin histórico en Redshift: guardar snapshot mensual propio).
SELECT
    country, kitchen_id, area_name,
    SUM(CASE WHEN classification = 'AUTHORIZE_STAFF' THEN quantity ELSE 0 END) AS planta_autorizada,
    SUM(CASE WHEN classification = '_102'            THEN quantity ELSE 0 END) AS planta_102,   -- significado por confirmar con People
    MAX(source_updatedat)                                                      AS ultima_modificacion
FROM fdgy_views.authorized_staff
WHERE status = 'ACTIVE'
  AND country = :country
GROUP BY 1, 2, 3;

-- 3b. Planta activa (PROXY) + horas: personas distintas con >= :min_turnos turnos en el mes.
-- Validado vs "Personal Actual" del Excel (mar-2026, umbral 8): coincide o ±1 en la mayoría de cocinas.
WITH t AS (
    SELECT country, kitchen_id,
           DATE_TRUNC('month', local_start_time)::date AS period,
           user_id,
           COUNT(*)                                   AS turnos,
           SUM(hours)                                 AS horas,
           SUM(total_extras)                          AS horas_extra,
           SUM(CASE WHEN reason = 'LACK_OF_STAFF' THEN total_extras ELSE 0 END) AS extras_falta_personal
    FROM fdgy_views.shifts
    WHERE country = :country
      AND local_start_time >= :date_from AND local_start_time < :date_to_exclusive
      AND end_time IS NOT NULL
      AND closed_by_system IS NOT TRUE
      AND kitchen_id NOT LIKE 'user_work_group:%'
    GROUP BY 1, 2, 3, 4
)
SELECT country, period, kitchen_id,
       COUNT(DISTINCT CASE WHEN turnos >= :min_turnos THEN user_id END) AS planta_activa_proxy,
       COUNT(DISTINCT user_id)                                          AS personas_con_turno,
       SUM(horas)                AS horas,
       SUM(horas_extra)          AS horas_extra,
       SUM(extras_falta_personal) AS horas_extra_falta_personal
FROM t
GROUP BY 1, 2, 3;
