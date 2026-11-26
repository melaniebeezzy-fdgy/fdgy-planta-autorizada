# Fuente People México: validación como fuente de planta

**Archivo:** "Reporte People México 2026" (Google Sheet de People, dueña Carol Velasco; última edición 26-nov-2026)
**Revisado:** 26-nov-2026
**Veredicto:** **Sí sirve, y es mejor que Redshift para la planta.** Reemplaza el "proxy por turnos" como fuente de planta activa y es la única fuente de la planta autorizada actual, de las vacantes y de los retiros.

> ⚠️ El archivo contiene datos personales sensibles (RFC, CURP, NSS, domicilios, cuentas bancarias, salarios). El aplicativo **solo extrae conteos agregados por cocina, cargo y fecha**. No se guarda ningún dato individual en esta carpeta.

## 1. Hojas útiles

| Hoja | Qué tiene | Uso en el aplicativo |
|---|---|---|
| **Data Vacantes MX** | Corte **semanal** desde el 29-dic-2025 (47 cortes) por cocina × cargo: planta autorizada, personal actual, vacantes (total/FT/MT), retiros del mes, ingresos y retiros de la semana, clasificación (Planta Autorizada / Nueva apertura / Piloto Medio Tiempo) | **Fuente oficial de planta autorizada y planta activa histórica** (fact_kitchen_staff) |
| **Bitacora 2026** (gid 379768143) | Maestro de 847 colaboradores: estatus, puesto, ubicación, **Dimensión 1 = kitchen_id**, fecha de ingreso, **fecha, tipo y motivo de baja**, tipo de contratación (FT/MT) | Planta activa a cualquier fecha (validación cruzada); **retiros mensuales** por cocina, tipo y motivo |
| **Resumen** | Foto actual por ciudad: autorizada, activos, cobertura, vacantes y **adicionales** (< 102/105 %, nuevos puntos, incapacidad + 30 días, preventivos/litigios) | Adicionales por novedades; "planta activa real" (sin litigios ni incapacidades largas) |
| Rotación semanal / Rotación Mes / Ops | Rotación por cocina y ciudad | Indicador complementario |
| Salarios 2026 | Costo empresa por cargo y ciudad | Costeo de solicitudes en el simulador (fase posterior) |

## 2. Planta autorizada actual (corte semana 23-nov-2026)

| Ciudad | Autorizada | Activos | Cobertura | Vacantes P.A. | Adicionales autorizados |
|---|---|---|---|---|---|
| CDMX | 209 | 202 | 96,7 % | 16 | 16 |
| GDL | 57 | 50 | 87,7 % | 6 | 8 |
| MTY | 65 | 63 | 96,9 % | 4 | 10 |
| Mérida | 18 | 17 | 94,4 % | 1 | 3 |
| Puebla | 14 | 16 | 114,3 % | 0 | 3 |
| Querétaro | 8 | 6 | 75,0 % | 1 | 1 |
| **México** | **371** | **354** | **95,4 %** | **28** | **40** |

* 46 ubicaciones: 42 cocinas + 3 CPs + **Lídice** (7 autorizadas, 0 activos, apertura sin `kitchen_id` en Avatar todavía).
* Adicionales (40 en el total del Resumen; las ciudades suman 41, una inconsistencia interna de la hoja): < 102/105 % = 10 · incapacidad + 30 días = 14 (15 en el detalle) · preventivos/litigios = 16. "Planta activa real" sin incapacidades largas ni litigios = **339**.
* **Redshift está desactualizado:** `authorized_staff` da 320 para MEX, que es exactamente el corte del 27-abr-2026 de este archivo. Desde entonces People subió la autorizada a 371 (nuevas aperturas Amsterdam, Narvarte, Londres, Toluca, Querétaro, Lídice e incrementos). → La planta autorizada del aplicativo debe salir del archivo de People, no de Avatar, mientras Avatar no se actualice.

## 3. Validaciones

**a) El Excel de análisis sale de este archivo.** La hoja "1. Planta autorizada" del Excel (297 autorizada / 307 activos) coincide con el corte del **2-mar-2026** de Data Vacantes MX (297 / 307). Por cocina coinciden 31 a 35 de 39.

**b) La Bitácora reconstruye la planta activa actual casi exacta.** Al 23-nov-2026: 354 en ambas fuentes. 41 de 45 cocinas idénticas y las otras 4 con ±1. Hay que excluir `101-ADMIN CDMX` (2 personas administrativas).

**c) La Bitácora NO sirve para reconstruir el histórico.** Hacia atrás subcuenta un 3–4 % (enero: 282 vs 294). Guarda solo la ubicación actual, así que los traslados entre cocinas y las promociones mueven a la persona en el pasado. → Para el histórico se usan los **cortes semanales de Data Vacantes MX**. La Bitácora se usa para retiros y para conciliar.

**d) Comparación con el proxy de turnos (Redshift `shifts`).** El proxy de ≥ 8 turnos difería ±1 a 2 por cocina. Con esta fuente **ya no hace falta**; queda solo como control cruzado (personas que marcan turnos y no están en planta, y al revés).

## 4. Problemas de calidad encontrados

1. **"Retiros mes" de Data Vacantes es poco confiable.** Agosto reporta 6 retiros; la Bitácora tiene 48 bajas con fecha en agosto. → Los retiros se toman de la Bitácora (`Fecha de Baja`, `Tipo de baja`, `Motivo de baja`).
2. La Bitácora solo tiene bajas desde el 22-dic-2025, así que no hay retiros de 2025.
3. El corte del 29-dic-2025 está duplicado (cada fila aparece dos veces). Ya se deduplica en la extracción.
4. Las vacantes vienen **netas** (negativo = persona de más) y separadas en FT/MT según la clasificación "Piloto Medio Tiempo".
5. Los nombres de cocina varían ("Santa Tere", "SANTA TERE", "Zona Tec", "MTY Centro"…). Se homologan con `mapeo_cocinas_people.csv`, que usa la columna "Dimensión 1" de la Bitácora (equivale al `kitchen_id`).
6. Las cocinas nuevas tienen `kitchen_id` con formato distinto ("53 Londres", "57 - Queretaro Centro"). Hay que validarlas contra `kitchens` en Redshift.
7. Los cortes semanales no caen siempre en lunes (17-mar, 22-mar, 17-may…). La regla mensual es **el último corte del mes**.

## 5. On Time: ¿es necesario?

**No para el cálculo de planta.** El requerimiento de personas depende solo de los platos y del modelo. En el Excel, el OT es una columna informativa ("OT Feb") que no entra en ninguna fórmula de requerimiento, y además está mal calculada.

Sigue siendo útil como **indicador de contexto** en la ficha de cocina y en el análisis de déficit vs desempeño. Si se incluye, la alternativa disponible es **WTS** (`orders_consolidado.is_wts`, Rappi/Uber/DiDi). Tiene un hueco de datos entre **feb y may-2026** (0 registros); desde junio está completo. Recomendación: dejarlo fuera del motor de cálculo y mostrar WTS solo como indicador opcional, marcando los meses sin dato.

## 6. Archivos generados (solo agregados, sin datos personales)

| Archivo | Contenido |
|---|---|
| `data/people/MEX/planta_semanal_cocina_cargo.csv` | 8.256 filas: corte × cocina × cargo × clasificación con autorizada, activos, vacantes FT/MT, retiros e ingresos |
| `data/people/MEX/planta_mensual_cocina.csv` | Último corte de cada mes por cocina (dic-2025 → nov-2026) |
| `data/people/MEX/retiros_mensuales_bitacora.csv` | Retiros por mes, cocina y tipo de baja |
| `data/people/MEX/mapeo_cocinas_people.csv` | Nombre de People → `kitchen_id` |

Totales mensuales (último corte del mes):

| Mes | Autorizada | Activos | Retiros (Bitácora) |
|---|---|---|---|
| ene-26 | 295 | 290 | 36 |
| feb-26 | 295 | 305 | 40 |
| mar-26 | 311 | 303 | 43 |
| abr-26 | 320 | 321 | 41 |
| may-26 | 329 | 330 | 49 |
| jun-26 | 316 | 328 | 53 |
| jul-26 | 316 | 318 | 49 |
| ago-26 | 346 | 330 | 48 |
| sep-26 | 348 | 345 | 41 |
| oct-26 | 346 | 353 | 38 |
| nov-26 (al 23) | 371 | 354 | 34 |

## 7. Impacto en el plan

* **MEX queda resuelto para planta** (autorizada, activa, vacantes, retiros, adicionales), con historia semanal desde enero 2026.
* La actualización mensual pasa a ser: leer Data Vacantes MX y la Bitácora del Google Sheet de People, agregarlas y guardar un snapshot.
* **Falta pedir el equivalente para Colombia y Perú.** Si People usa la misma plantilla, el extractor sirve sin cambios.
