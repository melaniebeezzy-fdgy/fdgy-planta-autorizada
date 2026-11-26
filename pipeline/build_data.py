"""Atajo: regenera data/people.json y el respaldo estático public/data.json.
Uso: python pipeline/build_data.py --corte 2026-11-25
La lógica de cálculo vive en lib/build.js (la misma que usa la API en Vercel)."""
import subprocess, sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
corte = sys.argv[sys.argv.index('--corte') + 1] if '--corte' in sys.argv else None
subprocess.run([sys.executable, os.path.join(ROOT, 'pipeline', 'build_people.py')], check=True)
if corte:
    subprocess.run(['node', os.path.join(ROOT, 'scripts', 'build_static.js'), corte], check=True)
