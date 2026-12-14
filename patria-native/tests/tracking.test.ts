import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,emptyState,normalizeBrand,templates,type State} from '../src/model';
import {trackingView} from '../src/trackingModel';
let sequence=0;
const at='2026-12-08T10:00:00Z';
const now=Date.parse(at);
const act=(s:State,type:string,payload:unknown)=>applyCommand(s,{id:'tracking-'+(++sequence),type,payload,at});
const setup=()=>act(act(emptyState(),'demo',{id:'d',date:'2026-12-08'}),'start',{dayId:'d'});

test('start gives only the current client tracking and approximate 15-minute ETA',()=>{
 const s=setup();assert.equal(s.tracking?.length,1);assert.equal(s.messages.length,2);
 assert.equal(s.messages[0].trackingId,s.tracking![0].id);assert.match(s.messages[0].body,/15 minutos aproximadamente/);
 assert.equal(s.messages[1].trackingId,undefined);assert.match(s.messages[1].body,/עוד משלוח אחד/);
 assert.equal(trackingView(s,s.tracking![0].id,now).status,'active');
});
test('delivery revokes the old view, clears its position and opens a new isolated view',()=>{
 let s=setup();const first=s.tracking![0].id;
 s=act(s,'trackingStep',{dayId:'d',id:first});
 s=act(s,'status',{dayId:'d',id:'d-0',status:'delivered'});
 assert.equal(trackingView(s,first,now).status,'ended');assert.equal(s.tracking![0].position,undefined);
 const next=s.tracking!.find(t=>!t.endedAt)!;assert.notEqual(first,next.id);assert.equal(next.deliveryId,'d-1');
 assert.equal(trackingView(s,next.id,now).status,'active');
 assert.throws(()=>act(s,'trackingStep',{dayId:'d',id:first}));
 const count=s.tracking!.length;s=act(s,'status',{dayId:'d',id:'d-0',status:'delivered'});assert.equal(s.tracking!.length,count);
});
test('cancel, incident, skip, reschedule and a changed first stop all revoke the earlier link',()=>{
 for(const status of ['cancelled','incident','skipped','rescheduled']){
  let s=setup();const first=s.tracking![0].id;
  s=act(s,'status',{dayId:'d',id:'d-0',status,date:'2026-12-09',targetId:'tomorrow',newId:'replacement'});
  assert.equal(trackingView(s,first,now).status,'ended',status);
 }
 let s=setup();const first=s.tracking![0].id;const ids=s.days[0].deliveries.map(d=>d.id);
 s=act(s,'reorder',{dayId:'d',ids:[ids[1],ids[0],...ids.slice(2)]});assert.equal(trackingView(s,first,now).status,'ended');
});
test('an expired or unknown link never exposes a position',()=>{
 const s=setup();assert.deepEqual(trackingView(s,'unknown',now),{status:'ended'});
 assert.deepEqual(trackingView(s,s.tracking![0].id,now+2*60*60*1000),{status:'ended'});
});
test('no consent means no tracking; revoking consent closes active tracking',()=>{
 let s=setup();const first=s.tracking![0].id;const d=s.days[0].deliveries[0];
 s=act(s,'edit',{dayId:'d',clients:[{...d,deliveryId:d.id,consent:false}]});
 assert.equal(trackingView(s,first,now).status,'ended');assert(!s.tracking!.some(t=>!t.endedAt));
});
test('updated defaults preserve custom templates and historical messages',()=>{
 const s=setup();s.templates.es.way='Mensaje personalizado';s.templates.en.done=templates.en.done.replaceAll('Patria','PATria');
 const result=normalizeBrand(s);assert.equal(result.templates.es.way,'Mensaje personalizado');assert.equal(result.templates.en.done,templates.en.done);
 assert.equal(JSON.stringify(result.messages),JSON.stringify(s.messages));
});

test('retry never sends an expired tracking link',()=>{
 let s=setup();const message=s.messages[0].id;
 s=act(s,'simulateFailure',{id:message});
 s=act(s,'status',{dayId:'d',id:'d-0',status:'delivered'});
 assert.throws(()=>act(s,'retry',{id:message}),/enlace cerrado/);
});
