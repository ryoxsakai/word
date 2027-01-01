import assert from 'node:assert/strict';
import { selectCrossoverPrintIndex } from '../../public/viewer/index-print-selection.js';
import { CROSSOVER_PRINT_INDEX_CANDIDATES } from '../../public/viewer/index-print-candidates.js';

const word=(spelling,id,loc)=>({spelling,kind:'word',targetId:id,loc,isRef:false});
const derivative=(spelling,id,loc)=>({spelling,kind:'derivative',targetId:id,loc,isRef:true});
const idiom=(spelling,id,loc,relationKind)=>({spelling,kind:'idiom',targetId:id,loc,isRef:false,...(relationKind?{relationKind}:{})});
const owner={key:'grammar-idiom-fde5a82f5456b9acb0ee',phrase:'be accustomed to O',no:32};
const synOwner={key:'syn-owner',phrase:'in fact',no:475};
const independentOther={key:'independent',phrase:'by chance',no:491};
const source=[
  word('broadcast','broadcast','1986'),
  derivative('broadcasting','broadcast','→ broadcast 1986'),
  derivative('broadcaster','broadcast','→ broadcast 1986'),
  word('another','another','1986'), // equal number, distinct ID
  word('broadcasting','independent-word','901'),
  idiom(owner.phrase,owner.key,'熟 32'),
  idiom('be accustomed to Ving',owner.key,'熟 32'),
  idiom(synOwner.phrase,synOwner.key,'熟 475'),
  idiom('as a matter of fact',synOwner.key,'熟 475','synonym'),
  idiom('same phrase other number',synOwner.key,'熟 476','synonym'),
  idiom('by chance',independentOther.key,'熟 491'),
  idiom('typed alternate',synOwner.key,'熟 475','alternate'),
  idiom('legacy alternate',synOwner.key,'熟 475'),
];
const snapshot=JSON.stringify(source);
const visible=[owner,synOwner,independentOther];
const got=selectCrossoverPrintIndex(source,visible);
assert.deepEqual(got.map(e=>e.spelling),[
 'broadcast','broadcaster','another','broadcasting','be accustomed to O',
 'in fact','same phrase other number','by chance','typed alternate','legacy alternate'
]);
assert.equal(JSON.stringify(source),snapshot,'source entries never changed');
assert.equal(CROSSOVER_PRINT_INDEX_CANDIDATES.length,331);
assert.equal(new Set(CROSSOVER_PRINT_INDEX_CANDIDATES.map(x=>JSON.stringify(x.slice(0,4)))).size,331);
assert.ok(CROSSOVER_PRINT_INDEX_CANDIDATES.every(r=>r[1]==='derivative'||r[1]==='idiom'));

// Missing/changed representative, moved number, or now-independent source:
// keep the original row, never infer a replacement from spelling alone.
assert.equal(selectCrossoverPrintIndex([source[1]],[]).length,1);
assert.equal(selectCrossoverPrintIndex([word('broadcast','broadcast','1987'),source[1]],[]).length,2);
assert.equal(selectCrossoverPrintIndex([word('broadcast','other','1986'),source[1]],[]).length,2);
assert.equal(selectCrossoverPrintIndex([source[0],derivative('broadcasting','broadcast','→ broadcast 1987')],[]).length,2);
assert.equal(selectCrossoverPrintIndex([source[0],source[1],{...source[1]}],[]).length,3,'ambiguous exact row protected');
assert.equal(selectCrossoverPrintIndex([source[0],{...source[0]},source[1]],[]).length,3,'ambiguous representative protected');
assert.equal(selectCrossoverPrintIndex([source[5],source[6]],[{...owner,phrase:'be accustomed to Ving'}]).length,2,'a newly independent canonical idiom must survive');
assert.equal(selectCrossoverPrintIndex([source[6]],[owner]).length,1,'missing representative retains alternate');
assert.equal(selectCrossoverPrintIndex([source[8]],[synOwner]).length,1,'missing canonical synonym target retains row');
assert.equal(selectCrossoverPrintIndex([source[7],source[8]],[]).length,2,'missing canonical owner record retains row');
assert.equal(selectCrossoverPrintIndex([source[7],source[8]],[{...synOwner,phrase:'as a matter of fact'}]).length,2,'typed entry cannot erase a current independent canonical phrase');
assert.equal(selectCrossoverPrintIndex([source[7],source[8]],[synOwner,{...synOwner}]).length,2,'ambiguous owner protected');
// Explicit rules cannot target an independent index entry or a different
// namespace, and chained omissions cannot delete a representative.
const invalid=[['broadcast','word','broadcast','1986','broadcasting','word','1986']];
assert.equal(selectCrossoverPrintIndex([source[0],word('broadcasting','broadcast','1986')],[],invalid).length,2);
console.log('Crossover print index approved exact projection and stale/independent guards passed');
