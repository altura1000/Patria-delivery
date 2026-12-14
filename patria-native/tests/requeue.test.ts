import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,emptyState,pending,type State,type Command} from '../src/model';
import {Engine,type Snapshot} from '../src/engine';
let seq=0;
const command=(type:string,payload:unknown):Command=>({id:'requeue-'+(++seq),type,payload,at:'2026-12-09T12:00:00Z'});
const act=(s:State,type:string,payload:unknown)=>applyCommand(s,command(type,payload));
const setup=()=>act(act(emptyState(),'demo',{id:'day',date:'2026-12-09'}),'start',{dayId:'day'});
test('skip preserves customer data, revokes tracking and advances to the next delivery',()=>{
 let state=setup();const original=state.days[0].deliveries[0],token=state.tracking![0].id;
 state=act(state,'status',{dayId:'day',id:original.id,status:'skipped'});
 assert.equal(pending(state.days[0])[0].id,'day-1');
 assert.deepEqual(state.days[0].deliveries[0],{...original,status:'skipped',reason:''});
 const old=state.tracking!.find(t=>t.id===token)!;assert.ok(old.endedAt);assert.equal(old.position,undefined);
 assert.equal(state.tracking!.find(t=>!t.endedAt)!.deliveryId,'day-1');
});
test('restore at end preserves the current tracking session and never duplicates a delivery',()=>{
 let state=act(setup(),'status',{dayId:'day',id:'day-0',status:'skipped'});
 const active=state.tracking!.find(t=>!t.endedAt)!.id;
 const restore=command('requeue',{dayId:'day',id:'day-0'});
 state=applyCommand(state,restore);state=applyCommand(state,restore);
 assert.deepEqual(pending(state.days[0]).map(d=>d.id),['day-1','day-2','day-3','day-4','day-5','day-0']);
 assert.equal(state.tracking!.find(t=>!t.endedAt)!.id,active);
 assert.equal(state.days[0].deliveries.length,6);
 assert.throws(()=>act(state,'requeue',{dayId:'day',id:'day-0'}),/disponible/);
});
test('restore before a chosen stop preserves order; restore first rotates tracking once',()=>{
 let state=act(setup(),'status',{dayId:'day',id:'day-0',status:'skipped'});
 state=act(state,'requeue',{dayId:'day',id:'day-0',beforeId:'day-3'});
 assert.deepEqual(pending(state.days[0]).map(d=>d.id),['day-1','day-2','day-0','day-3','day-4','day-5']);
 state=act(state,'status',{dayId:'day',id:'day-0',status:'skipped'});
 const active=state.tracking!.find(t=>!t.endedAt)!.id;
 state=act(state,'requeue',{dayId:'day',id:'day-0',beforeId:'day-1'});
 assert.equal(pending(state.days[0])[0].id,'day-0');
 assert.ok(state.tracking!.find(t=>t.id===active)!.endedAt);
 assert.equal(state.tracking!.filter(t=>!t.endedAt).length,1);
 assert.equal(state.tracking!.find(t=>!t.endedAt)!.deliveryId,'day-0');
});
test('stale target, delivered order and rescheduled order cannot be restored',()=>{
 let state=act(setup(),'status',{dayId:'day',id:'day-0',status:'skipped'});
 state=act(state,'status',{dayId:'day',id:'day-1',status:'delivered'});
 assert.throws(()=>act(state,'requeue',{dayId:'day',id:'day-0',beforeId:'day-1'}),/recorrido cambió/);
 assert.throws(()=>act(state,'requeue',{dayId:'day',id:'day-1'}),/disponible/);
 state=act(state,'status',{dayId:'day',id:'day-2',status:'rescheduled',date:'2026-12-10',targetId:'tomorrow',newId:'rescheduled'});
 assert.throws(()=>act(state,'requeue',{dayId:'day',id:'day-2'}),/disponible/);
});
test('all skipped deliveries can return and UI language persists without changing customer language',()=>{
 let state=setup();for(const d of state.days[0].deliveries)state=act(state,'status',{dayId:'day',id:d.id,status:'skipped'});
 assert.equal(pending(state.days[0]).length,0);assert.ok(state.tracking!.every(t=>t.endedAt));
 state=act(state,'requeue',{dayId:'day',id:'day-2'});assert.equal(pending(state.days[0])[0].id,'day-2');
 let saved:Snapshot={state,pending:[],selected:'day',version:1,language:'he'};
 const storage={read:()=>saved,write:(s:Snapshot)=>{saved=s;}};
 const engine=new Engine(storage);engine.language('en');
 assert.equal(new Engine(storage).snapshot.language,'en');
 assert.equal(saved.state.days[0].deliveries.find(d=>d.id==='day-1')!.language,'he');
});
