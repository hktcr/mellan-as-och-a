import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateHistoricalAggregates} from '../../docs/faltkarta/aggregate-view.mjs';
const wait=JSON.parse(readFileSync(new URL('../../docs/faltkarta/historical-aggregates.json',import.meta.url)));
const at=new Date('2027-01-01T10:00:00Z');
const sample=()=>({...wait,status:'ready',reason:'verified-coarse-bands',source:{providerId:1,layer:'SOS:SpeciesObservations',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/legalcode',termsUrl:'https://www.slu.se/artdatabanken/rapportering-och-fynd/oppna-data-och-apier/api-villkor/',sourceUrl:'https://sosgeo.artdata.slu.se/geoserver/SOS/ows'},coverage:{firstYear:2018,lastYear:2026,completeYears:9,completedBatches:3,acceptedRecords:90,retrievedFrom:'2027-01-01T08:00:00Z',retrievedTo:'2027-01-01T09:00:00Z'},generatedAt:'2027-01-01T09:10:00Z',rows:[{taxonId:'900001',name:'TESTFÅGEL',months:[{month:1,band:'25-49',areaHint:'both'},{month:3,band:'10-24',areaHint:null}]}]});
test('production waiting has no historical claims; only reviewed coarse rows may render',()=>{assert.equal(validateHistoricalAggregates(wait,at).rows.length,0);assert.equal(validateHistoricalAggregates(sample(),at).rows[0].months[1].areaHint,null);});
test('reject raw positions, exact counts/days, sensitive small cells and ambiguous sources',()=>{
 for(const change of [d=>d.rows[0].lat=56,d=>d.rows[0].months[0].day='2020-01-01',d=>d.rows[0].months[0].band='1-9',d=>d.rows[0].months[0].areaHint='overlap',d=>d.rows[0].months[0].count=25,d=>d.rows[0].months.push(d.rows[0].months[0]),d=>d.source.providerId=2,d=>d.coverage.completeYears=4,d=>d.generatedAt='2027-01-01T11:00:00Z']){
  const d=sample();change(d);assert.throws(()=>validateHistoricalAggregates(d,at));
 }
 assert.throws(()=>validateHistoricalAggregates({...wait,rows:sample().rows},at));
});
