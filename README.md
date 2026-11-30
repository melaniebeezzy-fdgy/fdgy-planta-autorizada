# Planta Operativa · Foodology

Aplicativo de análisis y planeación de planta (autorizada, activa y requerida) para México, Colombia y Perú.

## Arquitectura
```
navegador ── GET /api/data ──► función serverless (Vercel) ──► Redshift (solo lectura, SSL)
                                   │  + data/people.json (planta de People, agregada)
                                   └─ lib/build.js  (misma lógica que el respaldo estático)
          └─ si la API falla ──► public/data.json (respaldo estático)
```
* Las credenciales solo existen en las variables de entorno de Vercel; el navegador recibe JSON agregado por cocina y mes.
* `/api/data` agrega todo en SQL (9 consultas en paralelo) y se cachea 1 h (memoria + CDN, `stale-while-revalidate` 24 h).
* `/api/health` prueba la conexión sin exponer credenciales.
* Ventas, IF, horas, marcas, canales, catálogo, **planta activa y retiros (Avatar)** y autorizada de PER se leen **en vivo**. La planta autorizada y vacantes de People (MEX y COL) vienen de `data/people.json` y se actualizan con el pipeline.

### Variables de entorno (Vercel → Settings → Environment Variables)
| Variable | Valor |
|---|---|
| `WAREHOUSE_URL` | `postgres://user:pass@host:5439/data-prod-co` — **o** los 5 componentes: |
| `WAREHOUSE_HOST`, `WAREHOUSE_PORT` (5439), `WAREHOUSE_DATABASE` (`data-prod-co`), `WAREHOUSE_USER`, `WAREHOUSE_PASSWORD` | |
| `WAREHOUSE_SCHEMA` *(opcional)* | esquema de las vistas, por defecto `fdgy_views` |
| `WAREHOUSE_COMPANY` *(opcional)* | filtro `company_id`, por defecto `fdgy` (vacío = sin filtro) |
| `APP_MESES` *(opcional)* | meses de historia, por defecto 13 |

Tras cambiar variables: **Redeploy**.

## Módulos
1. **Resumen ejecutivo**: respuesta principal (déficit y exceso brutos), 4 KPI, comparativo por país, mapa de calor de ciudades, top 10 de cocinas críticas y evolución.
2. **Análisis operativo**: navegación Foodology › País › Ciudad › Cocina (ficha con diagnóstico automático).
3. **Planeación de planta**: planta sugerida por cocina con plan de redistribución por ciudad, y simulador de escenarios.
4. **Configuración**: metodología (fórmulas, parámetros, vigencias, umbrales) y calidad de datos (conexiones, fuentes, cobertura, hallazgos).

Detalle del rediseño en `docs/04_rediseno_ux.md`.

## Publicar en Vercel con GitHub
1. Crear el repositorio (vacío) en GitHub, por ejemplo `foodology-co/plata-autorizada`.
2. Desde esta carpeta:
   ```bash
   git init
   git add .
   git commit -m "Aplicativo de planta operativa: v1"
   git branch -M main
   git remote add origin https://github.com/foodology-co/plata-autorizada.git
   git push -u origin main
   ```
3. En Vercel: **Add New → Project → Import** el repositorio. Framework preset: **Other**. No hace falta build: `vercel.json` ya indica `outputDirectory: public`.
4. Recomendado: en Vercel → Settings → Deployment Protection, activar **Vercel Authentication** para que solo el equipo vea el sitio (los datos son internos).

## Actualización
* **Ventas, IF, horas, catálogo:** automático (la API lee Redshift; caché de 1 h).
* **Planta de People (mensual o cuando People actualice sus reportes):**
  1. Descargar los reportes como .xlsx **fuera de esta carpeta** (contienen datos personales).
  2. Extraer agregados y regenerar `data/people.json`:
     ```bash
     python pipeline/extract_people_mex.py ~/Downloads/Reporte_People_Mexico_2026.xlsx
     python pipeline/extract_people_col.py ~/Downloads/Reporte_People_Colombia_2026.xlsx
     python pipeline/extract_people_col_per.py ~/Downloads/Rotacion_Col.xlsx ~/Downloads/Rotacion_Peru.xlsx   # retiros COL/PER y activos PER
     python pipeline/build_data.py --corte AAAA-MM-DD   # people.json + respaldo estático (opcional --corte)
     ```
* **Listado de cocinas (Maestro de KPIs → hoja Kitchen List):** define qué es Cocina, CP, Punto Físico o Cinnabon.
  Puntos físicos, Cinnabon y eventos quedan **fuera del análisis**. Si cambia el listado: descargar la hoja como CSV y
     ```bash
     python pipeline/build_kitchen_master.py ~/Downloads/Kitchen_List.csv   # genera data/kitchen_master.json
     ```
  3. `git add . && git commit -m "People <mes>" && git push` → Vercel redeploya solo.
* **Respaldo estático** (`public/data.json`): se regenera desde `data/raw/*.csv` con `node scripts/build_static.js AAAA-MM-DD` (consultas en `sql/04_extracciones_app.sql`). Solo se usa si la API falla.

Requisitos locales: Python 3.10+ con `openpyxl`, y Node 18+.

## Fuentes
| Dato | Fuente |
|---|---|
| Platos, pedidos, marcas, canales | Redshift `orders_consolidado` + `order_items` (unidades principales, pedidos Finalized) |
| IF | Redshift `ontime_infull_order` (1 − órdenes con queja / órdenes) |
| Horas y horas extra por falta de personal | Redshift `shifts` (Avatar) |
| **Planta activa (3 países)** | Redshift `avatar_users` (Avatar, en vivo): contratos vigentes al cierre de cada mes; mes en curso a ayer. Áreas cocina, punto físico y CP |
| **Retiros (3 países)** | Redshift `avatar_users`: fecha y tipo de retiro |
| Planta autorizada y vacantes MEX / COL | People – Reportes People México y Colombia 2026 (Data Vacantes, cortes semanales) |
| Planta autorizada PER | Avatar (`authorized_staff`, vigente; sin histórico) |
| Activos People (referencia) | Se muestran como comparación junto al dato de Avatar |

## Modelo de requerimiento
`config/capacity_models.json`. Por defecto, Modelo 1: `ROUND(0.000449 × platos_mes + 3.61)`, regresión de planta activa vs platos de las cocinas de México (oct-2025). Configurable por país desde la pestaña Metodología. Ver `docs/` para la auditoría completa.
