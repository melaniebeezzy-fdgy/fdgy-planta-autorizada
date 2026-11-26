# Planta Operativa · Foodology

Aplicativo de análisis y planeación de planta (autorizada, activa y requerida) para México, Colombia y Perú.
Sitio estático: `public/index.html` + `public/app.js` + `public/data.json`. No expone credenciales: los datos llegan agregados por cocina y mes.

## Módulos
Resumen general · México · Colombia · Perú (planta, volumen, productividad, relaciones) · Detalle por cocina (con diagnóstico automático) · Simulador · Metodología · Calidad de datos.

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

## Actualización mensual
1. **Redshift** → ejecutar `sql/04_extracciones_app.sql` y guardar cada resultado como CSV en `data/raw/` (mismo nombre).
2. **People** → descargar como .xlsx (fuera de esta carpeta: contienen datos personales) y extraer los agregados:
   ```bash
   python pipeline/extract_people_mex.py ~/Downloads/Reporte_People_Mexico_2026.xlsx
   python pipeline/extract_people_col_per.py ~/Downloads/Rotacion_Col.xlsx ~/Downloads/Rotacion_Peru.xlsx
   ```
3. Generar los datos del sitio: `python pipeline/build_data.py --corte AAAA-MM-DD` (último día con ventas cerradas).
4. `git add . && git commit -m "Datos <mes>" && git push` → Vercel publica solo.

Requisitos: Python 3.10+ y `openpyxl` (`pip install openpyxl`).

## Fuentes
| Dato | Fuente |
|---|---|
| Platos, pedidos, marcas, canales | Redshift `orders_consolidado` + `order_items` (unidades principales, pedidos Finalized) |
| IF | Redshift `ontime_infull_order` (1 − órdenes con queja / órdenes) |
| Horas y horas extra por falta de personal | Redshift `shifts` (Avatar) |
| Planta autorizada y activa MEX, vacantes, retiros | People – Reporte People México 2026 (Data Vacantes MX, Bitácora 2026) |
| Planta activa y retiros COL / PER | People – Informes de Rotación Cocinas Col / Perú 2026 |
| Planta autorizada COL / PER | Avatar (`authorized_staff`, vigente; sin histórico) |

## Modelo de requerimiento
`config/capacity_models.json`. Por defecto, Modelo 1: `ROUND(0.000449 × platos_mes + 3.61)`, regresión de planta activa vs platos de las cocinas de México (oct-2025). Configurable por país desde la pestaña Metodología. Ver `docs/` para la auditoría completa.
