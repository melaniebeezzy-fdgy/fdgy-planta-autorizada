# Aplicativo de Análisis y Planeación de Planta — Diagnóstico Fase 1

**Proyecto:** plata-autorizada · **Fecha:** 26-nov-2026 · **Autora:** Melanie Romero (Operations Excellence)
**Fuente funcional:** `Analisis Planta Mar RR MX.xlsx` (copia exportada del Google Sheet "Analisis Planta Mar RR MX", dueña Ana María Reyes, última edición 10-nov-2026)
**Fuente de datos:** Redshift (`fdgy_views.*`, vía conector de solo lectura)

> Resumen en 6 líneas
> 1. El Excel es un modelo de **un solo corte (MEX, marzo 2026 run-rate)**, no un histórico mensual. Todo se arma con XLOOKUP/SUMIFS sobre 4 hojas de datos pegadas desde Superset y una hoja de planta pegada a mano.
> 2. El modelo vigente es **Modelo 1: `ROUND(0.000449 × platos_mes + 3.61)`**, una regresión lineal (trendline) de *planta activa vs platos mensuales* de **octubre 2025**. El Modelo 2 (`0.000672x + 2`) es una regla de bandas de ~1.500 platos/persona que quedó rota (`#REF!`).
> 3. **Platos** se reproducen desde Redshift con diferencia **0,00 %** (Polanco, mar 1–24: 20.586 = 20.586) usando `order_items` principales de **todas** las órdenes (incluye canceladas).
> 4. **IF** se reproduce exacto (`1 − quejas/órdenes`, `ontime_infull_order`). **On Time no se pudo reproducir** y la fórmula de OT del Excel está **mal construida** (da valores negativos).
> 5. **Planta autorizada** existe en Redshift (`authorized_staff`) pero **solo la versión vigente, sin histórico**. **Planta activa** no existe como tabla: se aproxima con personas distintas con turnos (`shifts`). **Retiros y vacantes no están en Redshift.**
> 6. La carpeta `plata-autorizada` estaba vacía: **no hay aplicación previa**; se construye desde cero reutilizando el conector Redshift existente.

---

## 1. Estructura del Excel

12 hojas (2 ocultas). Es una exportación de Google Sheets: varias fórmulas aparecen como `__xludf.DUMMYFUNCTION` (funciones propias de Sheets: `FILTER`, `xlookup` en minúscula).

| # | Hoja | Rol | Tamaño | Alimenta a |
|---|---|---|---|---|
| — | **Control** (oculta) | Catálogo de llaves: marca→código, nombre de cocina (People)→`kitchen_id`, nombre de cocina (Superset)→`kitchen_id`, 3 CPs | 40 filas | Todas |
| — | **Dropdown** (oculta) | Listas de cocinas y marcas para validación | 34 filas | — |
| A | **Propuesta lineal** | Modelo principal: planta vs requerimiento Nov / Mar RR / Abr / May / Jun (crecimiento plano 5 %, 15 %, 26 %) | 36 cocinas | Worksheet formula |
| B | **Simulacion Propuesta Lineal** | Igual a A pero con volúmenes Abr-May-Jun de la hoja C + ajuste manual por cocina (col AE) | 36 cocinas | Request People |
| C | **Request People** | Solicitud a People: planta actual, modelo Abr/May, **nueva planta autorizada (manual)**, +102 %, costo, O/D por persona | 41 + tablas | — |
| D | **Simulación Abr May Jun** | Escenario de volumen por cocina: quita asiáticas, ajusta DiDi, Ads Rappi +54 %, nuevas marcas/turbo +6/8/10 %, Mundial +13 % | 115.969 filas de datos + 35 cocinas | B |
| E | **Worksheet formula** | Origen del gráfico de regresión (planta activa vs platos) | 34 cocinas | Gráfico 3 |
| F | **Rango personas x PTs** | Tabla de bandas personas ↔ platos (Modelo 2) | 25 filas | — (rota) |
| 1 | **1. Planta autorizada** | Pegado manual de People: autorizada, actual, retiros, % cobertura, vacantes FT/MT, adicionales por novedades | 45 filas | A, B, C |
| 2 | **2. IF diario** | Pegado de Superset (saved query 606): órdenes, quejas, IF, OT por cocina-día, 12-feb a 12-mar-2026 | 1.038 filas | A, B |
| 3 | **3. Platos x Cocina** | Pegado de Superset (saved query 588): unidades por cocina-día-hora, **1–24 mar 2026** | 12.213 filas | A, B |
| 4 | **4. Platos x cocina simulación** | Misma consulta 588, **nov 2025 completo** | 15.119 filas | A, B |

**Llaves de cocina.** Tres nomenclaturas conviven: nombre People (`Coapa`, `CD Judicial`), nombre Superset (`Santa Teresita`, `San Jerónimo`) y `kitchen_id` (`05 COAPA`). La hoja Control las traduce. El `kitchen_id` es el mismo de Redshift → **será la llave única del aplicativo**.

**Gráficos.** 3 dispersiones con línea de tendencia lineal (ecuación visible, R² oculto): platos vs cocina en A y B, y planta activa vs platos en E.

**Imagen** en hoja D con los supuestos del escenario (asiáticas, 5 cocinas DiDi, Ads Rappi 54 %, nuevas marcas 6/8/10 %, Mundial 13 % "a total sin ensaladas y HF") y el resultado: +7,2 / +16,1 / +26,7 personas en cocinas y +0,8 / +1,9 / +3,1 en CPs para Abr/May/Jun.

---

## 2. Metodología actual (cómo se calcula hoy)

```
Platos del mes (por cocina)
   Nov-25   = SUMIFS(units, kitchen) / 30 × 31            ← mes completo normalizado a 31 días
   Mar-26RR = SUMIFS(units 1–24 mar, kitchen) / 24 × 31   ← run-rate de 24 días a 31
   Abr/May/Jun = Mar RR × 1,05 / 1,15 / 1,26              (hoja A)
              = escenario hoja D × 96 % (Abr y Jun; May sin 96 %)  (hoja B)

Personas requeridas = ROUND(0,000449 × Platos_mes + 3,61, 0)  [+ ajuste manual col AE en hoja B]

Brechas
   Requerido − Autorizada        (hoja A col U, hoja B cols Y-AA)
   Modelo Mar RR − Modelo Nov    (col V / AB)

Productividad "platos x persona x día"
   Nov    = Platos_Nov / Autorizada / 31
   Mar RR = Platos_MarRR / Requerido / 31     (hoja A)  ó  / Autorizada / 31  (hoja B)

IF Feb  = 1 − Σquejas / Σórdenes          (hoja 2, 12-feb→12-mar)
OT Feb  = 1 − Σquejas / Σontime            ← ERROR (ver §7)

Planta "+102 %"  = Autorizada + adicionales por novedades ("< 102/105 %")
Nueva planta autorizada (Request People) = decisión manual, apoyada en Modelo Abril/Mayo
Costo = C2C por persona (≈ 1.170–1.250) y estimado 1.265 × personas + 9.000
```

**Totales MEX que deja el modelo:** autorizada 265 · activa 275 · requerida Mar RR 266 · Abr 272 · May 287 · Jun 305 (hoja A). Con escenario de hoja B: 262 / 272 / 284 / 303; "Subida FINAL" acordada: 277 (Abr), 286 (May), 297 (Jun).

---

## 3. Fórmulas identificadas

### 3.1 Modelo de dimensionamiento

| | Modelo 1 (vigente) | Modelo 2 (alterno) | Modelo "autorizada" |
|---|---|---|---|
| Fórmula | `ROUND(0.000449·X + 3.61, 0)` | `0.000672·X + 2` (bandas) | `0.0004·X + 4.56` |
| Dónde | A!M:Q, B!N:R (36 cocinas × 5 meses) | F!A2, F!B4:B6, F!H5 | Solo rótulo A!I1 / B!J1 |
| X | Platos **mensuales** (unidades principales) por cocina | Platos mensuales | Platos mensuales |
| Y | **Planta activa** | Personas (con buffer `1+abs(F38)` que ya no existe) | Planta autorizada |
| Origen | Regresión lineal (trendline de Sheets) de **oct-2025**: rótulo "Planta activa Oct: 4.49E-04·x + 3.61" | Regla operativa: 1 persona por banda de 1.500 platos/mes (= 50 platos/día) desde 4 personas con 1.500 platos | Regresión de oct-2025 sobre autorizada |
| Estado | En uso en todos los cálculos | **Roto** (`#REF!` en 3 celdas, `#N/A` en 53) | No se usa |
| Periodo | Oct-25 (datos no incluidos en el archivo) | Sin fecha | Oct-25 |

**Validación independiente** con los datos del mismo archivo (regresión OLS, 36 cocinas MEX):

| Ajuste | Pendiente | Intercepto | R² |
|---|---|---|---|
| Activa vs Platos Mar RR (hoja E) | 0,000423 | 4,03 | 0,86 |
| Activa vs Platos Nov-25 | 0,000388 | 4,08 | 0,81 |
| Autorizada vs Platos Mar RR | 0,000435 | 3,67 | 0,87 |

→ El Modelo 1 es consistente con los datos recientes (pendiente 0,00039–0,00045). Implica **≈ 2.230 platos/mes por persona marginal** y una base fija de ~3,6 personas por cocina.
→ Modelo 2 es más exigente: sobre Mar RR da **280** personas (vs 266 del Modelo 1) y 293 si se redondea hacia arriba.
→ **No hay diferenciación por país ni por tipo de cocina**: el modelo se ajustó solo con MEX. Para COL y PER hay que re-estimarlo (ver §8).
→ Es una regresión **descriptiva** (cuánta gente *tenemos* por volumen), no un estándar de capacidad (cuánta gente *necesitamos*). Al usarla como requerimiento se hereda la eficiencia/ineficiencia de octubre.

### 3.2 Buffers
* **102 %** (hojas 1 y C): no se aplica como multiplicador; es un **conteo manual de personas adicionales** ("< 102/105 %", "Nuevos puntos", "Incapacidad + 30 días", "Preventivos/Litigios"). Total MEX: 8 adicionales → 305 = 297 + 8.
* **105 %**: solo aparece en rótulos ("Planta autorizada + 105 %", "Actual Autorizada + 105 %"); las celdas en realidad traen la autorizada sin multiplicar.
* En Redshift, `authorized_staff.classification = '_102'` (16 filas, 21 personas, solo AUXILIAR DE COCINA) es muy probablemente este mismo concepto. **Pendiente confirmar con People.**
* → Se modelan como **parámetros por país** (`buffer_pct`, default 0) más un campo **adicionales_por_novedades** (personas), nunca como regla universal.

### 3.3 Otras fórmulas relevantes
* `Var = (Mar RR − Nov) / Nov` (A!T) y `(Mes − Mes anterior)/Mes anterior` (B!V:X).
* Request People: `Incrementos = IF(Nueva − Actual < 1, "", Nueva − Actual)`; `O/Persona = O/D LW × 1,2 / personas`.
* Simulación D: `Abril sin asiáticas = Mar RR − Bamboo Wok + Chow Lin` (**signo errado**, ver §7); `Ordenes actividad Didi = Didi Mar RR − promedio(Didi Ene, Feb)` solo en 5 cocinas; `+ Rappi 54 %`; `× 1,06 / 1,08 / 1,10`; `× 1,13` Mundial.

---

## 4. Fuentes de datos disponibles (Redshift `fdgy_views`)

| Necesidad | Vista / campo | Estado | Nota |
|---|---|---|---|
| País, ciudad, cocina, kitchen_id, tipo, estado | `kitchens` (`country`, `city`, `kitchen_id`, `name`, `type`, `status`, `tier`) | ✅ | Sin fecha de apertura/cierre → derivar de primera/última orden |
| Fecha | `orders_consolidado.order_day` / `order_month` (local) | ✅ | |
| Pedidos | `orders_consolidado` (`id`, `order_state`) | ✅ | Hasta D-1, 3 años |
| **Platos** | `order_items.total_units` con `type='principal'` ⨝ `orders_consolidado` | ✅ **validado 100 %** | Ventana de ~14 meses (desde oct-2025). Para más historia → snapshot propio |
| Ventas | `orders_consolidado.gmv`, `gross_sales` (moneda local) | ✅ | |
| Marca | `orders_consolidado.brand_id`, `brand` | ✅ | |
| Canal | `orders_consolidado.provider_new_name` | ✅ | |
| **Planta autorizada** | `authorized_staff` (`quantity`, `area_name`, `position_name`, `classification`) | ⚠️ solo vigente | Sin histórico; último cambio 28-abr-2026. COL 243 personas en 37 cocinas (≈ 6,6/cocina, revisar si está completa) |
| **Planta activa** | `shifts` → `COUNT(DISTINCT user_id)` por cocina-mes | ⚠️ proxy | No hay maestro de empleados. Con ≥ 8 turnos en el mes cuadra con "Personal Actual" del Excel en la mayoría de cocinas (ver §5) |
| Horas trabajadas / extras | `shifts.hours`, `total_extras`, `reason='LACK_OF_STAFF'`; `hour_reports` | ✅ | Valioso como indicador de déficit real |
| Novedades de personal (incapacidad, permiso) | `user_schedules` (novedad del día) | ✅ parcial | Para "personal adicional por novedades" |
| **Retiros** | — | ❌ | Solo en el reporte manual de People |
| **Vacantes FT/MT** | — | ❌ | Solo en el reporte manual de People |
| **IF** | `ontime_infull_order.is_infull` / `orders_consolidado.is_complaint` | ✅ **validado exacto** | Últimos ~3 días incompletos |
| Quejas | mismo | ✅ | |
| **On Time** | `orders_consolidado.is_wts`, `minutes_*`, `display_info_is_late`; `ontime_infull_order.is_waiting_time` | ⚠️ definición no confirmada | `is_wts` = 0 en feb-2026 para MEX; ninguna variante reproduce el Excel |
| Producción CP | `productions`, `mep_*` | ✅ | Para la planta de CPs en fase posterior |

Las vistas de "Novelty" (`novelty`) son novedades de **inventario**, no de personal.

---

## 5. Validación contra el Excel

### 5.1 Platos — ✅ cuadra
Consulta: unidades `principal` de `order_items` por `kitchen_id` y `order_day`, MEX.

| Cocina | Excel mar 1–24 | Redshift Finalized | Redshift Finalized + Canceled |
|---|---|---|---|
| 03 POLANCO | 20.586 | 20.456 (−0,63 %) | **20.586 (0,00 %)** |
| Total 36 cocinas mar 1–24 | 236.399 | 235.268 (−0,48 %) | ≈ 236.399 |
| Total 36 cocinas nov-25 | 319.328 | 316.753 (−0,81 %) | ≈ 319.328 |

→ La consulta 588 de Superset suma **todas las órdenes, incluidas las canceladas**. Decisión propuesta: el aplicativo usará **Finalized** como "platos terminados" (un plato cancelado no se termina) y mostrará la versión "Excel-compatible" solo en la pestaña de Metodología para trazabilidad. Diferencia esperada: ≈ −0,5 % a −0,8 %. Excepciones: 51 SAMARA (+5 %), 52 MANACAR (+13 %), 45 ESTADIO nov (−6 %) → revisar mapeo de nombre/fecha de apertura.

### 5.2 IF — ✅ cuadra
Polanco 12-feb-2026: Excel 456 órdenes / 10 quejas / IF 0,97807 → Redshift 456 / 10 / 0,97807. San Jerónimo: 165 / 3 idéntico.
Definición: **IF = 1 − Σ is_infull / Σ órdenes** (por orden, todas las plataformas). Es la misma que el skill IF-SKU usa a nivel orden.

### 5.3 On Time — ❌ no reproducible aún
El Excel trae una columna `ontime` (conteo; Polanco = 54) y `ontime__1 = 1 − ontime/órdenes` (0,8816). Probé `is_wts`, `display_info_is_late`, `wts>0`, `minutes_cooking_time>15/20`, cola→listo >10/12/15 min, espera domiciliario >5/10 min: ninguna da 54 / 35. Hace falta el SQL de la saved query **606** en Atlas (Superset); el conector de Atlas en esta sesión requiere volver a iniciar sesión.

### 5.4 Planta autorizada — ⚠️ cuadra con la planta *posterior* al Excel
`authorized_staff` (vigente desde 28-abr-2026) refleja la "nueva planta" decidida en el Excel, no la de marzo: Polanco 16 (Excel marzo 15, rótulo "16 Autorizada"), Doctores 14 ("14 Autorizada"), Del Valle 11 (marzo 10). Totales MEX hoy: 320 en 40 ubicaciones (incluye CPs y 54 CENTR INTERLOMAS). → Para meses anteriores a abr-2026 la autorizada debe venir del archivo de People (carga inicial).

### 5.5 Planta activa — ⚠️ proxy aceptable
Personas distintas con ≥ 8 turnos entre 1 y 24 de marzo vs "Personal Actual" del Excel: Doctores 13/13, Del Valle 10/10, Churubusco 9/9, Coapa 8/8, Santa Fe 8/8, Polanco 16/15, Santa Teresita 10/9, Montejo 8/9, MTY Centro 3/4. Sin umbral de turnos, el conteo se infla (rotación, apoyos, entrenamiento). → Parámetro configurable `min_turnos_mes` (default 8, ajustable a días del periodo).

---

## 6. Tablas y campos que se utilizarán

| Entidad del aplicativo | Origen | Granularidad |
|---|---|---|
| `dim_kitchen` | `kitchens` + primera/última orden en `orders_consolidado` | kitchen_id |
| `fact_kitchen_volume` | `orders_consolidado` ⨝ `order_items` (principal) | día × cocina × marca × canal |
| `fact_kitchen_performance` | `ontime_infull_order` (+ `orders_consolidado` para OT cuando se defina) | día × cocina |
| `fact_kitchen_staff` | `authorized_staff` (snapshot mensual propio) + `shifts` (activa proxy, horas, extras) + **carga mensual People** (retiros, vacantes, adicionales) | mes × cocina |
| `fact_staff_requirement` | Calculada por el motor (no se guarda en Redshift) | mes × cocina × modelo |
| `dim_capacity_model` | Archivo de configuración versionado en el repo | país × modelo × vigencia |

Agregación siempre en SQL (mes × cocina = ~100 filas por país por mes); el frontend nunca recibe filas de órdenes.

---

## 7. Problemas de calidad (Excel y datos)

**Errores de fórmula en el Excel**
1. **OT mal calculado**: `1 − Σquejas / Σontime` mezcla quejas con órdenes tarde. Correcto sería `1 − Σontime / Σórdenes`. Genera −0,78 en 39 MONTERREY CENTRO y valores sin sentido en el resto.
2. **"Abril sin asiáticas"**: resta Bamboo Wok pero **suma** Chow Lin.
3. **Escalado inconsistente de Mar RR**: hoja A `/24×31`, hojas B y D `/24×30`; luego la productividad de B divide por 31 un volumen de 30 días.
4. **Haircut 96 %** aplicado a Abril y Junio pero no a Mayo (hoja B, cols K-M).
5. **Productividad** dividida por autorizada (Nov) o por requerida (Mar RR), **nunca por activa**, y por días calendario (31), no operativos.
6. **"Caída ventas SS Abr" (2,5 %)** se calcula y no se usa.
7. **Referencias rotas**: `Sheet14` (hoja eliminada, A!BL4 y B!BR4 → `#N/A`), `#REF!` en "Rango personas x PTs" (buffer F38 eliminado), 53 `#N/A` por nombres que no existen en Control.
8. **Rótulos que no coinciden con el cálculo**: "Planta autorizada + 102 %" / "+105 %" traen la autorizada sin buffer; "IF Feb" cubre 12-feb a 12-mar.
9. Datos de entrada **pegados a mano** (platos, IF, planta): no hay trazabilidad de cuándo se actualizaron.

**Datos**
10. Planta autorizada **sin histórico** en Redshift → no se puede reconstruir el pasado ni detectar cambios sin un snapshot propio.
11. No hay **maestro de empleados** (estado, fecha de ingreso/retiro, tipo de contrato FT/MT).
12. `shifts.position` no está homologado (≈ 100 variantes); hay grupos de trabajo (`user_work_group:*`) que no son cocinas.
13. `is_wts` vacío en feb-2026 para MEX; On Time sin definición oficial documentada.
14. COL: 243 personas autorizadas para 37 cocinas — posible carga incompleta en Avatar.
15. `kitchens` no tiene fechas de apertura/cierre; `order_items` solo guarda ~14 meses.
16. Reviews llegan con ~3 días de retraso → IF del mes en curso está subestimado.
17. Meses parciales (run-rate) mezclados con meses completos en la misma tabla.

---

## 8. Arquitectura propuesta

**Punto de partida:** la carpeta del proyecto estaba vacía; no existe aplicación, endpoints, autenticación ni caché previos que reutilizar. Lo que sí existe y se reutiliza: (a) el acceso de solo lectura a Redshift `fdgy_views` (curado y documentado), (b) las saved queries de Atlas/Superset como referencia, (c) la identidad visual Foodology (Poppins + paleta).

```
plata-autorizada/
├── docs/                 diagnóstico, metodología, diccionario de datos
├── sql/                  consultas versionadas (una por fact), parametrizadas por país y mes
├── config/
│   └── capacity_models.json   modelos por país y vigencia (Modelo 1, Modelo 2, buffers)
├── inputs/people/        carga mensual de People: retiros, vacantes, adicionales (CSV por país-mes)
├── pipeline/             extracción mensual → snapshots inmutables
│   └── snapshots/AAAA-MM/{país}/*.parquet|csv + manifest.json (fuente, hash, fecha de corte)
├── engine/               motor de cálculo puro (requerimiento, brechas, productividad, escenarios)
├── api/                  endpoints de agregados (resumen, país, cocina, simulación)
└── app/                  frontend (navegación lateral, 7 vistas)
```

**Principios**
* **Snapshots mensuales inmutables**: cada corte guarda los agregados y un `manifest` (consulta, fecha, filas, hash). Recalcular un mes crea una versión nueva; nunca se sobrescribe. Así se reconstruye qué datos usó cada análisis y se construye el histórico de planta autorizada que Redshift no guarda.
* **Motor separado de la presentación**: las fórmulas viven en un solo módulo con pruebas contra los valores del Excel.
* **Modelos configurables** por país y vigencia; Modelo 1 por defecto en MEX; COL y PER con el mismo modelo marcado como "no validado" hasta re-estimarlo con sus propios datos.
* **Reales vs simulados**: los escenarios se guardan aparte (`scenarios/`) y nunca escriben en snapshots.
* **Credenciales** solo en backend (variables de entorno); el frontend consume JSON agregado.
* **Calidad de datos** como vista propia: cobertura de cada fuente por país-mes, cocinas sin planta, sin turnos o sin ventas, meses parciales marcados.

**Opción de despliegue (a decidir):** (1) página publicada en claude.ai con los snapshots embebidos y actualización por tarea programada mensual — la más rápida, sin infraestructura; o (2) servicio web (p. ej. Render/Lovable) con backend que consulte Redshift con credenciales propias — requiere que Data Platform entregue un usuario de servicio de solo lectura. Las consultas y el motor sirven para ambas.

---

## 9. Plan de implementación

| Fase | Entregable | Depende de |
|---|---|---|
| **1. Auditoría** ✅ | Este diagnóstico + SQL validado + config de modelos | — |
| **2. Modelo de datos** | 4 consultas mensuales (volumen, performance, staff-proxy, autorizada) para MEX/COL/PER, oct-2025 → nov-2026; homologación de cocinas; primer snapshot; reporte de calidad | — |
| **3. Aplicación inicial** | Navegación + Resumen ejecutivo + vistas MEX/COL/PER + ficha de cocina con datos reales | Fase 2 |
| **4. Análisis** | Histórico, comparativos mes/mes y año/año, correlaciones planta ↔ IF / horas extra, diagnóstico automático por cocina | Fase 3; On Time definido |
| **5. Simulador** | Escenarios conservador/base/optimista/personalizado, crecimiento por cocina, comparación de modelos | Fase 2 |
| **6. Automatización** | Tarea mensual de snapshot, controles de calidad, indicador de última actualización | Decisión de despliegue |

**Lo que necesito de ti / de otras áreas para cerrar brechas**
1. **On Time**: SQL de la saved query 606 de Atlas (o reconectar Atlas en esta sesión) y la definición oficial de OT.
2. **People (por país, mensual)**: planta autorizada histórica (al menos oct-2025 → abr-2026), personal activo oficial, retiros, vacantes FT/MT, adicionales por novedades. Una plantilla CSV simple bastaría.
3. Confirmar el significado de `classification = '_102'` en `authorized_staff`.
4. Confirmar si COL y PER usan el mismo modelo o si se re-estima por país (recomendado).
5. Elegir opción de despliegue (§8).
