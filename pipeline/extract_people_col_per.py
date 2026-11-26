"""Extrae activos y retiros mensuales por cocina de los Informes de Rotación de People (COL y PER).
Uso: python pipeline/extract_people_col_per.py <col.xlsx> <per.xlsx>
Solo guarda conteos agregados (sin datos personales)."""
import sys, csv, openpyxl, warnings
warnings.filterwarnings('ignore')
MAPC={'Cocina Barranquilla Norte':'32 BARRANQUILLA','Riomar':'74 RIOMAR','50 Chico':'50 CHICO','ACOPIO BOGOTA':'04 ACOPIO BOG','CC SANTAFE':'56 SANTAFE BOG','Cocina Andes':'08 ANDES','Cocina Castellana':'02 PARQUE 93','Cocina Chapinero':'03 CHAPINERO','Cocina Chia':'13 CHIA','Cocina Colina':'06 COLINA','Cocina Cedritos':'71 CEDRITOS','Cocina Engativa':'15 ENGATIVA','Cocina Kennedy':'38 KENNEDY','Cocina Usaquen':'01 USAQUEN','Cocina Veraguas':'45 VERAGUAS','Cocina Villa del Prado':'36 VILLA DEL PRADO','CC Fontanar':'62 FONTANAR','Salvio':'39 SALVIO','Titan':'55 TITAN','Plaza Claro Cinnabon':'66 PLAZA CLARO CINNA','Plaza Claro':'67 PLAZA CLARO COURT','Calle 109':'65 CALLE 109','Arrecife':'69 ARRECIFE','Conecta':'68 CONECTA CALLE 26','Cocina Cabecera':'42 CABECERA','Cocina Ingenio':'46 INGENIO','Cocina San Fernando':'24 SAN FERNANDO','Cocina Santa Monica':'22 SANTA MONICA','Cocina Cartagena':'33 CARTAGENA','ACOPIO MEDELLIN':'09 ACOPIO MED','CC Arkadia':'63 ARKADIA','Cocina Bello':'18 BELLO','Cocina Envigado':'14 ENVIGADO','Cocina Itagui':'29 ITAGUI','Cocina Laureles':'12 LAURELES','Cocina Manila':'11 MANILA','Cocina Sabaneta':'73 SABANETA','Santa fe Med':'57 SANTAFE MED','Viva Medellin':'58 VIVA MED','We Work':'72 WE WORK','Cocina Pereira':'28 PEREIRA',
 'CP Lima':'01 CP LIMA','La Alborada':'04 LA ALBORADA','La Molina':'03 LA MOLINA','Miraflores':'08 GONZALES PRADA','San Isidro':'01 SAN ISIDRO','Surquillo':'06 SURQUILLO'}
POR_CONFIRMAR={'Miraflores'}  # Castellana = 'Calle 93 (Castellana)' = 02 PARQUE 93 (confirmado en Reporte People Colombia)
MES={'Enero':1,'Febrero':2,'Marzo':3,'Abril':4,'Mayo':5,'Junio':6,'Julio':7,'Agosto':8,'Septiembre':9,'Octubre':10,'Noviembre':11,'Diciembre':12}
def run(path, country, out_path):
    wb=openpyxl.load_workbook(path,read_only=True,data_only=True)
    ws=[w for w in wb.worksheets if 'Detalle x CC 2026' in w.title][0]
    rows=[list(r) for r in ws.iter_rows(values_only=True)]
    hi=next(i for i,r in enumerate(rows) if 'Enero' in r)
    mcols=[(i,h) for i,h in enumerate(rows[hi]) if h in MES]
    out=[]
    for r in rows[hi+2:]:
        if len(r)<2 or not r[1] or r[1]=='CC': continue
        for i,h in mcols:
            a=r[i] if i<len(r) else None; b=r[i+1] if i+1<len(r) else None
            if isinstance(a,(int,float)) or isinstance(b,(int,float)):
                out.append([country,f'2026-{MES[h]:02d}-01',r[0],str(r[1]).strip(),MAPC.get(str(r[1]).strip(),'SIN MAPEO'),
                            'por_confirmar' if r[1] in POR_CONFIRMAR else 'ok',
                            a if isinstance(a,(int,float)) else '', b if isinstance(b,(int,float)) else 0])
    with open(out_path,'w',newline='') as fo:
        w=csv.writer(fo); w.writerow(['country','period','ciudad','cc_people','kitchen_id','mapeo','personal_activo','retiros']); w.writerows(out)
    return out
if __name__=='__main__':
    for p,c in [(sys.argv[1],'COL'),(sys.argv[2],'PER')]:
        o=run(p,c,f'data/people/{c}/activos_retiros_mensual.csv')
        print(c,len(o),max(x[1] for x in o),[x[3] for x in o if x[4]=='SIN MAPEO'])
