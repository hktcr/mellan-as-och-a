"""Export only an explicitly complete, public-approved personal year list; no positions or private timestamps."""
import argparse,datetime as dt,json,os,pathlib,tempfile
from next_candidates import validate_crosses,reconcile_public,instant,iso,UTC,YEAR,BOUNDARY,ROOT,namekey
from history_import import private_path
GOAL=170
def result(doc,now,finds):
    empty={'year':YEAR,'goal':GOAL,'boundaryVersion':BOUNDARY,'status':'unverified','verifiedAt':None,'species':[]}
    if doc is None:return empty
    crosses=validate_crosses(doc,now)
    reconcile_public(crosses,finds)
    if not all(r['publicCrossApproved'] for r in crosses.values()):return empty
    # Public time describes checklist coverage, not the time of any observation.
    through=instant(doc['completeThrough']);through=through.replace(second=0,microsecond=0,minute=through.minute-through.minute%10)
    return {**empty,'status':'verified','verifiedAt':iso(through),'species':sorted([{'taxonId':r['taxonId'],'name':r['name']} for r in crosses.values()],key=lambda r:namekey(r['name']))}
def main():
    p=argparse.ArgumentParser();p.add_argument('--crosses');p.add_argument('--output',required=True);a=p.parse_args()
    output=pathlib.Path(a.output).resolve()
    if output.is_relative_to(ROOT) and output!=ROOT/'docs/data/species.json':raise ValueError('Invalid output')
    doc=json.loads(private_path(a.crosses).read_text()) if a.crosses else None
    data=result(doc,dt.datetime.now(UTC),json.loads((ROOT/'docs/data/finds.json').read_text()))
    output.parent.mkdir(parents=True,exist_ok=True);fd,p=tempfile.mkstemp(prefix='.year-',dir=output.parent);os.close(fd);temp=pathlib.Path(p)
    try:temp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n');temp.replace(output)
    finally:
        if temp.exists():temp.unlink()
    print(data['status'])
if __name__=='__main__':main()
