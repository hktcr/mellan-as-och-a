"""Read-only comparison of the preexisting public field map and exact released project geometry."""
import pathlib,json,hashlib
from osgeo import ogr,osr
root=pathlib.Path(__file__).resolve().parents[2]/'docs'
geo=root/'assets/omradesgrans-v1.geojson';data=root/'faltkarta/map-data.json'
g=json.loads(geo.read_bytes());d=json.loads(data.read_bytes())
assert hashlib.sha256(geo.read_bytes()).hexdigest()==d['source_sha256']=='a9097fc647d61d6dae55242d8b055d3e0068d44aea108de349939061c7824847'
assert d['projection']=='EPSG:3006' and d['version']=='MASA-2027-FYRA-V1.0'
ogr.UseExceptions();osr.UseExceptions()
a=osr.SpatialReference();a.ImportFromEPSG(4326);a.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
b=osr.SpatialReference();b.ImportFromEPSG(3006);b.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
transform=osr.CoordinateTransformation(a,b)
ref={}
for f in g['features']:
    x=ogr.CreateGeometryFromJson(json.dumps(f['geometry']));x.Transform(transform)
    if not x.IsValid():x=x.MakeValid()
    ref[f['properties']['id']]=x
ref['overlap']=ref['as'].Intersection(ref['a'])
for name,key in [('as','as'),('a','a'),('middle','mellanzon'),('union','total'),('overlap','overlap')]:
    x=ogr.CreateGeometryFromJson(json.dumps({'type':'MultiPolygon','coordinates':d['zones'][name]}))
    if not x.IsValid():x=x.MakeValid()
    y=ref[key];diff=x.SymDifference(y).GetArea();print(name,'km²',x.GetArea()/1e6,'referens',y.GetArea()/1e6,'symmetrisk differens m²',diff)
    assert diff<0.01
print('PASS: exact fixed V1.0 geometry, no new cartographic details.')
