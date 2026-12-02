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
4. **Personas requeridas** = `máx(5, REDONDEAR(horas requeridas × (1 + buffer) ÷ horas por persona))`.

## Calibración al 26-nov-2026 (may–oct 2026)
| País | Cocina-mes usadas | a (h fijas) | b (h/plato) | R² |
|---|---|---|---|---|
| México | 61 de 225 | 430 | 0,1177 | 0,80 |
| Colombia | 35 de 135 | 508 | 0,0905 | 0,88 |
| Perú | 15 de 28 | 27 | 0,1433 | 0,84 |

## Parámetros editables (Metodología)
Minutos no productivos (30), alimentación por turno (1 h), días por semana (6), mínimo por cocina (5), buffer de ausentismo (0 %), meses de calibración (6), tolerancia para "adecuada" (0).

## Cuidados
- Perú calibra con pocas observaciones (15); conviene revisarlo cada mes.
- Las cocinas más grandes (Polanco, Doctores) quedan cerca del borde del rango observado: el modelo extrapola.
- Colombia sale con más déficit que con el modelo anterior porque la jornada legal bajó a 42 h: con la misma gente hay menos horas disponibles.

## Platos ponderados por tiempo de marca (nov-2026)

No todos los platos cargan igual a la cocina. El modelo pondera los platos por el tiempo de cocción y empaque de cada marca.

**Fuente:** `orders_consolidado.minutes_cooking_to_packing` (cocción: cocinando → empaque) y `minutes_packing_to_waiting_for_delivery` (empaque: empaque → listo), con los platos de `order_items` (`type = 'principal'`). Ventana: últimos 3 meses completos.

**Órdenes válidas** (se excluyen registros mal marcados), por país y marca:
- cocción ≥ 1 min y empaque ≥ 0,25 min (por debajo, el paso no se marcó);
- cocción y empaque dentro de [Q1 − 1,5·IQR, Q3 + 1,5·IQR] de su país y marca.

Con la ventana ago–oct 2026 quedaron válidas el 82 % (COL), 88 % (MEX) y 83 % (PER) de las órdenes con tiempos.

**Cálculo:**
```
min/plato marca  = Σ (cocción + empaque) / Σ platos             (órdenes válidas)
factor marca     = min/plato marca ÷ min/plato del país          (marcas con < 100 órdenes válidas → 1)
platos estándar  = Σ platos de cada marca en la cocina-mes × factor marca
platos modelo    = platos × (1 − peso) + platos estándar × peso   (peso por defecto 100 %)
horas necesarias = a + b × platos modelo                         (calibración por país, igual que antes)
```

El tiempo del KDS es tiempo de reloj de la orden, no horas-persona: un cocinero atiende varias órdenes a la vez y parte del trabajo ocurre en la mise en place. Por eso se usa como **peso relativo** entre marcas, y la conversión a horas la sigue dando la calibración con horas reales de Avatar. El factor de cada marca se aplica igual a todo el histórico.

**Ajuste observado** (R² de horas productivas vs volumen, cocinas benchmark, may–oct 2026):

| País | Platos simples | Platos estándar |
|---|---|---|
| México | 0,86 | 0,86 |
| Colombia | 0,88 | 0,83 |
| Perú | 0,84 | 0,78 |

En Colombia y Perú los platos estándar explican un poco peor las horas reales. La causa probable son las marcas Turbo: registran ~2,5 min por plato frente a ~5–7 de las marcas regulares, pero parte de su trabajo ocurre antes, en la preparación previa, que el KDS no mide. El parámetro «Peso del tiempo por marca» (Configuración) permite mezclar platos simples y estándar.

## Regla de planeación: el mes anterior explica el siguiente (nov-2026)

La planta sugerida del mes M se calcula con los platos del mes M − 1. Octubre explica la planta de noviembre y noviembre la de diciembre.
- Si el mes M − 1 está en curso, sus platos se proyectan a mes completo (run-rate). Cuando el mes cierra, la sugerida se recalcula con los platos reales.
- El aplicativo agrega el mes siguiente al último con ventas como mes de **planeación**. Ese mes no tiene ventas, horas ni calidad. Su activa, autorizada y vacantes son las vigentes hoy, copiadas del mes en curso.
- Planeación de planta abre directamente en ese mes.
- La calibración (a, b) no cambia: sigue midiendo cuántas horas necesita un volumen en el mismo mes. El rezago solo aplica al calcular la planta.
- El diagnóstico de eficiencia de una cocina compara sus horas reales con las horas que pide el modelo para el volumen del mismo mes.

## Carga fija por horario de operación (Perú)

Perú tiene pocas cocinas (5) y la regresión `horas = a + b × platos` daba una carga fija negativa (a ≈ −141 h), que no tiene sentido operativo. Para los países con horario de operación cargado (`config/horarios_operacion.json`, tabla *Plataforma* del equipo) se cambia la estimación:

* **a (carga fija) no se estima, se calcula por cocina:** `a = horas abiertas por semana × días del mes ÷ 7 × personas mínimas en piso`. El parámetro `carga_fija.personas_min_piso` (en `config/capacity_models.json`) es 1: es lo que implica la carga fija estimada en Colombia (≈ 439 h) y México (≈ 315 h). Cada estación cuenta por separado (San Isidro = cocina + sushi).
* **b (horas por plato) = mediana de `(horas productivas − a) ÷ platos modelo`** de cada cocina-mes de la muestra benchmark. La mediana evita que una cocina grande (San Isidro, ~12.000 platos) domine la pendiente, como pasa con mínimos cuadrados.
* El mínimo de 5 personas por cocina se mantiene.
* En la calibración vigente (6 meses): b ≈ 0,085 h/plato (Colombia 0,099) y R² 0,88, frente a 0,78 con el ajuste anterior.
* La sugerida por equipo de San Isidro usa la carga fija de cada estación (horario de cocina y de sushi) más b × los platos ponderados de cada equipo; la sugerida de la cocina completa se reparte en proporción a esas horas.

## Estabilidad de la sugerida (dic-2026)
La sugerida de un mes no baja respecto a lo sugerido en los últimos `ventana_sin_bajar_meses` (6) meses, incluido el mes que se planea: sugerida = máx(modelo del mes, modelo de cada uno de los 5 meses anteriores de la misma cocina). Así, si en la ventana se sugirieron 5 personas, no se baja a 4. `calc()` conserva el cálculo puro en `reqModelo`; el simulador compara contra ese valor. Parámetro en `config/capacity_models.json`.

## Sugerida por día y franja (dic-2026)
En la tabla de Planeación cada cocina puede desplegar la sugerida en 14 franjas (lun AM, lun PM … dom PM). AM = órdenes antes de las 15:00 (`FRANJA_CORTE_H` en `lib/queries.js`, igual al corte del `time_slot` del warehouse), PM = desde las 15:00.

- Datos: consulta `franjas` (platos y nº de días con venta por día de semana × franja, por cocina y mes). Se guardan en `rows[].fr = {p[14], d[14]}`. El respaldo estático (`data/raw/franjas.csv`) solo trae oct y nov 2026; la API en vivo trae toda la ventana.
- Cálculo (`sugFranjas` en `app.js`): platos por día de la franja = platos ÷ días con venta, ponderados por el mix de marcas de la cocina. Horas de la franja = carga fija mensual ÷ días del mes ÷ 2 + pendiente × platos/día. Personas de la franja = sugerida × horas de la franja ÷ promedio de horas de las 14 franjas. Así el promedio simple de las 14 franjas es la sugerida (incluye el mínimo de 5 y la regla de no bajar de la ventana de 6 meses).
- Outliers: franjas a ±`franja_outlier_pct` (20 %) o más de la sugerida; pico en rojo y valle en azul.
- No es una planeación de turnos: no considera traslapes ni horarios de entrada/salida; muestra dónde se concentra la demanda.

## Costo de cubrir el déficit (dic-2026, Colombia)
Planeación muestra por cocina **Por contratar** (Sugerida − Activa si es positiva), **Sin autorizar** (las que superan las vacantes ya autorizadas, Autorizada − Activa), **Costo por persona** y **Costo mensual** = Por contratar × costo por persona. Hoy solo Colombia (`costos.COL` en `config/capacity_models.json`).

- Costo por persona = salario + auxilio de transporte + recargos nocturno y dominical/festivo + cargas de ley sobre todo eso.
- Salario mínimo 2026: $1.750.905 y auxilio $249.095 (Decretos 1469 y 1470 de 2025). El salario real se escribe en Metodología ("Salario mensual por persona, Colombia") o en `costos.COL.salario_base`; el auxilio solo aplica si el salario es ≤ 2 SMMLV.
- Recargos (Ley 2466 de 2025): jornada nocturna 19:00–06:00 con 35 %; domingo/festivo 90 % desde jul-2026 y 100 % desde jul-2027 (la tabla `recargo_dominical_festivo` cambia sola según el mes consultado); si coinciden se suman. Valor de la hora = salario ÷ 210 (jornada de 42 h/semana), de modo que recargo mensual = salario × % de horas × porcentaje.
- El % de horas nocturnas y de domingo/festivo sale de los turnos reales de cada cocina (vista `shifts`, últimos 3 meses completos, sin turnos cerrados por el sistema; consulta `recargos`, `D.recargos`). Las cocinas con menos de 30 turnos usan el promedio de Colombia (`D.recargos._pais`). El respaldo estático (`data/raw/recargos.csv`) trae sep–nov 2026.
- Cargas: cesantías 8,33 %, intereses 1 %, prima 8,33 % (sobre salario + auxilio + recargos), vacaciones 4,17 % (solo salario), pensión 12 %, ARL riesgo I 0,522 % y caja 4 % (sobre salario + recargos). Empresa exonerada de salud, SENA e ICBF (salarios < 10 SMMLV). No incluye dotación, bonos ni horas extra.
- Supuestos a confirmar con Nómina: clase de riesgo ARL, tratamiento de las prestaciones sobre los recargos y el descanso compensatorio por trabajo dominical.
- El total suma solo los déficits; no netea los excesos de otras cocinas (redistribuir es una alternativa a contratar).

## Umbral de platos por persona y contratación en el simulador

**Umbral por ciudad.** Para cada cocina se calcula platos/persona = platos del mes base (mes anterior, proyectado a mes completo) ÷ personas activas. El umbral de una ciudad es un % (por defecto 85 %, parámetro `umbral_prod_pct`, editable en Metodología y en el Simulador) de la mediana de esa métrica entre las cocinas de la ciudad. Con menos de `umbral_min_cocinas_ciudad` (3) cocinas se usa la mediana del país. Una cocina por debajo del umbral con personas por contratar se marca **“Eficiencia primero”**: antes de contratar se revisan tiempos y eficiencia.

**Contratación en el simulador.** Se define cuántas personas contratar por ciudad o por país (por defecto, lo recomendado = déficit de las cocinas sobre el umbral). La asignación entrega de a una persona a la cocina con más personas faltantes; en empate, a la de más platos/persona. Las cocinas bajo el umbral no reciben personas (su costo se muestra como “costo evitado”) salvo que se fuercen manualmente en la columna “Forzar”. Lo no asignado queda como déficit restante. Costo mensual = personas asignadas × costo por persona (con cargas y recargos, solo Colombia).

## Marcas Turbo: tiempo estándar de su marca full service

Las marcas Turbo (nombre terminado en "Turbo") registran menos minutos por plato porque parte del trabajo (MEP) se hace antes de la entrega; medirlas tal cual baja el promedio de las cocinas que las operan y subestima su carga. Por eso su tiempo estándar **no es el propio**: usa el de su marca full service gemela (p. ej. "Almuerzos de la Casa Turbo" ← "Almuerzos de la Casa") o, si no hay gemela con órdenes válidas suficientes, el promedio full service del país (factor ×1,00). El promedio de referencia del país también se calcula solo con marcas full service. El factor medido de cada Turbo se conserva solo como referencia (tabla de tiempos en Análisis operativo).
