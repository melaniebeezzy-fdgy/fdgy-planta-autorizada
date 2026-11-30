# Rediseño UX/UI (v2)

## Pregunta que responde
¿Tenemos la capacidad de planta adecuada para el volumen que procesamos y dónde necesitamos intervenir?

## Navegación
| Menú | Contenido | Pregunta operativa |
|---|---|---|
| Resumen ejecutivo | Respuesta principal · 4 KPI (activo, sugerido, brecha, platos) · franja secundaria (autorizada, cobertura, cocinas, productividad) · comparativo por país · mapa de calor de ciudades · top 10 cocinas · evolución | ¿Cómo estamos y dónde está el problema? |
| Análisis operativo | Ruta Foodology › País › Ciudad › Cocina (cada nivel es un desplegable) | ¿Por qué ocurre y en qué cocinas? |
| Planeación de planta | Planta sugerida por cocina (switch de país + Global), plan por ciudad (redistribuible vs contratación neta), simulador | ¿Qué hacemos? |
| Configuración | Metodología (fórmulas, modelos, parámetros, vigencias, umbrales) · Calidad de datos (conexiones, fuentes, faltantes, hallazgos) | ¿Cómo se calcula y qué tan confiable es? |

## Reglas que se conservan
- Fórmulas, modelo de horas productivas, calibración, fuentes y endpoints sin cambios.
- Activa, sugerida, autorizada, brecha y cobertura se comparan sobre la misma base: cocinas con planta sugerida. Los totales (con CP y cocinas sin operación) se muestran como detalle.
- La **brecha neta** compensa cocinas entre sí; por eso se muestran también **déficit bruto** (Σ brechas negativas) y **exceso bruto** (Σ brechas positivas).
- Mes en curso: platos reales y proyección a mes completo, marcada como PROYECTADO; en gráficos, el último tramo va punteado y la barra en tono claro.
- Platos = unidades principales de pedidos Finalized; nunca se igualan a pedidos.
- Productividad = Σ platos del mes / Σ planta activa de las mismas cocinas.
- Ciudades se agrupan por país + ciudad: nunca se mezclan países.

## Semáforos (editables en Configuración)
- Brecha de país/ciudad: déficit < −5 % de la sugerida (rojo), adecuada ±5 % (verde), exceso > +5 % (ámbar).
- Cocina: usa la tolerancia en personas (por defecto 0).
- Cobertura (activa ÷ autorizada): verde 97–110 %, ámbar 90–97 % o > 110 %, rojo < 90 %.
- Indicadores informativos (crecimiento, productividad, IF, On Time, horas extra): escala azul de menor a mayor, sin color de alerta.

## On Time
No hay definición oficial en Redshift. Se muestra **On Time (WTS)** = 1 − órdenes con espera del domiciliario > 5 min ÷ órdenes con dato de espera (`ontime_infull_order.is_waiting_time`, solo Rappi, Uber y DiDi). Sin dato cuando cubre < 30 % de las órdenes de la cocina; la fuente no tiene dato entre feb y may-2026. Es informativo: no entra en la planta sugerida. Cuando exista la definición oficial (saved query 606 de Atlas), se reemplaza en `lib/queries.js`.
