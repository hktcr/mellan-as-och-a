// Only known coarse, reviewed aggregate cells; never render raw points or exact dates/counts.
const BOUNDARY='MASA-2027-FYRA-V1.0';
const fields=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===k.slice().sort().join('|');
const timestamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(s)&&/Z$|[+-]\d\d:\d\d$/.test(s)&&Number.isFinite(Date.parse(s));
const positive=n=>Number.isSafeInteger(n)&&n>0;
const source={providerId:1,layer:'SOS:SpeciesObservations',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/legalcode',termsUrl:'https://www.slu.se/artdatabanken/rapportering-och-fynd/oppna-data-och-apier/api-villkor/',sourceUrl:'https://sosgeo.artdata.slu.se/geoserver/SOS/ows'};
export const bandLabels={'10-24':'10–24 artdagar','25-49':'25–49 artdagar','50-99':'50–99 artdagar','100+':'100+ artdagar'};
export const areaLabels={as:'Främst Söderåsen',a:'Främst Rönneådalen inkl. mellanzonen',both:'Belagt stöd i båda breda delområdena'};
export function validateHistoricalAggregates(doc,now=new Date()){
 if(!fields(doc,['schemaVersion','boundaryVersion','status','reason','source','coverage','generatedAt','rows'])||doc.schemaVersion!==1||doc.boundaryVersion!==BOUNDARY||!['not-produced','ready','limited'].includes(doc.status)||!Array.isArray(doc.rows)||doc.rows.length>1000)throw Error('Ogiltigt historiskt aggregat');
 if(doc.status==='not-produced'){
   if(doc.reason!=='private-history-not-exported'||doc.source!==null||doc.coverage!==null||doc.generatedAt!==null||doc.rows.length)throw Error('Tomt läge innehåller data');
   return doc;
 }
 if(doc.reason!==(doc.status==='ready'?'verified-coarse-bands':'no-supported-reviewed-cells')||((doc.status==='ready')!==Boolean(doc.rows.length)))throw Error('Motstridigt historiskt läge');
 if(!fields(doc.source,Object.keys(source))||Object.entries(source).some(([k,v])=>doc.source[k]!==v)||!timestamp(doc.generatedAt)||Date.parse(doc.generatedAt)>+now)throw Error('Källidentitet saknas');
 const c=doc.coverage;
 if(!fields(c,['firstYear','lastYear','completeYears','completedBatches','acceptedRecords','retrievedFrom','retrievedTo'])||![c.firstYear,c.lastYear,c.completeYears,c.completedBatches,c.acceptedRecords].every(positive)||c.lastYear>2026||c.firstYear>c.lastYear||c.completeYears<5||c.completeYears!==c.lastYear-c.firstYear+1||!timestamp(c.retrievedFrom)||!timestamp(c.retrievedTo)||Date.parse(c.retrievedFrom)>Date.parse(c.retrievedTo)||Date.parse(c.retrievedTo)>Date.parse(doc.generatedAt))throw Error('Historisk täckning saknas');
 const ids=new Set();
 for(const r of doc.rows){
  if(!fields(r,['taxonId','name','months'])||typeof r.taxonId!=='string'||!/^[1-9]\d{0,19}$/.test(r.taxonId)||ids.has(r.taxonId)||typeof r.name!=='string'||r.name.trim()!==r.name||r.name.length<1||r.name.length>100||/[\x00-\x1f\x7f]/.test(r.name)||!Array.isArray(r.months)||r.months.length<1||r.months.length>12)throw Error('Ogiltig historisk art');
  ids.add(r.taxonId);
  let prior=0;
  for(const m of r.months){
   if(!fields(m,['month','band','areaHint'])||!Number.isInteger(m.month)||m.month<1||m.month>12||m.month<=prior||!Object.hasOwn(bandLabels,m.band)||!(m.areaHint===null||Object.hasOwn(areaLabels,m.areaHint)))throw Error('Ogiltig månadsaggregering');
   prior=m.month;
  }
 }
 return doc;
}
