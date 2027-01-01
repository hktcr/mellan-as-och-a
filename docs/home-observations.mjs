import {loadPublicFinds,visiblePoints,countLabel} from './observation-core.mjs';
import {makeObservationMap,observationDescription} from './map-observations.mjs';
const pins=document.getElementById('home-pins');
const status=document.getElementById('home-map-status');
const map=makeObservationMap(pins,null,{interactive:false});
loadPublicFinds('./data/finds.json').then(data=>{
  const points=visiblePoints(data.rows,{first:true,other:false});
  const latest=map.render(points);
  const message=data.status==='not-imported'
    ? 'Inga verifierade publika årskryss har lagts in för 2027 ännu.'
    : !latest ? 'Inga årskryss med visbar position ännu.'
    : `${countLabel(points.length,'synligt årskryss','synliga årskryss')}. Senaste: ${observationDescription(latest)}.`;
  status.textContent=message;
  pins.setAttribute('aria-label',message);
}).catch(()=>{status.textContent='Det publika fyndunderlaget kunde inte läsas eller godkändes inte. Inga punkter visas.';});
