import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot, chooseSnapshot } from './snapshot.mjs';

const example = {
  date:'2026-01-02', timeZone:'Asia/Shanghai', checkedAt:Date.parse('2026-01-01T16:10:00Z'),
  today:3, total:17, todayUV:2, totalUV:12,
  cities:[{city:'London',country:'GB',lat:51.5,lon:0,band:3}]
};
test('publish only public aggregate fields and valid dates', () => {
  const data = snapshot({...example, tag:'private', cities:[{...example.cities[0],visitors:7,region:'x'}]});
  assert.deepEqual(data,example);
  for(const bad of [{today:50},{todayUV:4},{timeZone:'invalid'},{date:'2026-01-01'},{cities:[{...example.cities[0],lat:51.455}]}]) {
    assert.equal(snapshot({...example,...bad}),null);
  }
});
test('preserve the last good snapshot and skip time-only publications', () => {
  const newer = {...example, checkedAt:example.checkedAt+1000};
  assert.equal(chooseSnapshot(example,null).changed,true);
  assert.equal(chooseSnapshot(newer,example).changed,false);
  assert.equal(chooseSnapshot({...newer,total:18},example).changed,true);
  assert.equal(chooseSnapshot({...newer,cities:[]},example).changed,true);
  assert.equal(chooseSnapshot(null,example).selected,example);
  assert.equal(chooseSnapshot(example,newer).selected,newer);
  assert.throws(()=>chooseSnapshot(null,null));
});
