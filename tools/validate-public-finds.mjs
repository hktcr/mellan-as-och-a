// Run on the exact candidate before any approved publication. This validates structure,
// not the human decision that an observation and its position may safely be disclosed.
import {readFile} from 'node:fs/promises';
import {validatePublicFinds} from '../docs/observation-core.mjs';
const file=process.argv[2]??new URL('../docs/data/finds.json',import.meta.url);
try {const result=validatePublicFinds(JSON.parse(await readFile(file,'utf8')));console.log(`PASS: ${result.rows.length} verifierade, explicit publika poster; ${result.rows.filter(r=>r.positionApproved).length} explicit godkända kartpunkter. Manuell sekretess- och årskryssgranskning krävs också.`);}catch(e){console.error(`FAIL: ${e.message}`);process.exitCode=1;}
