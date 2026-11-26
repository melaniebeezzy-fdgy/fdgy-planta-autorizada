# Modelo 3 · Horas productivas (modelo por defecto)

Reemplaza a la regresión del Excel (personas = 0,000449 × platos + 3,61) como modelo por defecto en los tres países.
Los modelos 1 y 2 siguen disponibles en la pestaña Metodología para comparar.

## Lógica
1. **Horas productivas reales** de cada cocina en el mes (Avatar):
   `horas registradas − turnos × (1 h de alimentación + 30 min no productivos)`.
2. **Calibración por país**, con los últimos 6 meses completos:
   `horas_productivas = a + b × platos_mes` (mínimos cuadrados).
   Solo entran cocinas de domicilios con ≥ 1.500 platos y de **buen desempeño**: IF ≥ mediana del país y % de horas extra por falta de personal ≤ mediana.
   `a` = horas fijas de la cocina (jefe, segundo, apertura/cierre); `b` = horas que agrega cada plato. Capta las economías de escala.
3. **Horas productivas por persona al mes**:
   `(jornada legal semanal − 6 días × 30 min) × 52/12`.
   - México: 48 h en 2026 (46 en 2027, 44 en 2028, 42 en 2029, 40 en 2030) → 195 h.
   - Colombia: 44 h hasta jul-2026, 42 h desde agosto (Ley 2101 de 2021) → 169 h.
   - Perú: 48 h → 195 h.
4. **Personas requeridas** = `máx(4, REDONDEAR(horas requeridas × (1 + buffer) ÷ horas por persona))`.

## Calibración al 26-nov-2026 (may–oct 2026)
| País | Cocina-mes usadas | a (h fijas) | b (h/plato) | R² |
|---|---|---|---|---|
| México | 61 de 225 | 430 | 0,1177 | 0,80 |
| Colombia | 35 de 135 | 508 | 0,0905 | 0,88 |
| Perú | 15 de 28 | 27 | 0,1433 | 0,84 |

## Parámetros editables (Metodología)
Minutos no productivos (30), alimentación por turno (1 h), días por semana (6), mínimo por cocina (4), buffer de ausentismo (0 %), meses de calibración (6), tolerancia para "adecuada" (0).

## Cuidados
- Perú calibra con pocas observaciones (15); conviene revisarlo cada mes.
- Las cocinas más grandes (Polanco, Doctores) quedan cerca del borde del rango observado: el modelo extrapola.
- Colombia sale con más déficit que con el modelo anterior porque la jornada legal bajó a 42 h: con la misma gente hay menos horas disponibles.
