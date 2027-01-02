import {loadPublicFinds,visiblePoints,countLabel} from './observation-core.mjs';
import {recentYearTickIds} from './spotlight-core.mjs';
import {makeObservationMap,observationDescription} from './map-observations.mjs?v=spotlight02';
const pins=document.getElementById('home-pins');
const status=document.getElementById('home-map-status');
const map=makeObservationMap(pins,null,{interactive:false});
loadPublicFinds('./data/finds.json').then(data=>{
  const points=visiblePoints(data.rows,{first:true,other:false});
  const recentIds=recentYearTickIds(data.rows);
  const latest=map.render(points,{recentIds});
  const message=data.status==='not-imported'
    ? 'Inga årskryss på kartan ännu.'
    : !latest ? 'Inga årskryss med visbar position ännu.'
    : `${countLabel(points.length,'synligt årskryss','synliga årskryss')}. Senaste synliga: ${observationDescription(latest)}.`;
  status.textContent=message;
  pins.setAttribute('aria-label',`${message} Röda ringar visar kryss inom de tre senaste kalenderdagarna, räknat från det senaste publicerade kryssdatumet.`);
}).catch(()=>{status.textContent='Det publika fyndunderlaget kunde inte läsas eller godkändes inte. Inga punkter visas.';});
