import {test} from 'node:test';
import assert from 'node:assert/strict';
import {messageStatus,type Receipt,type ReceiptStatus} from '../src/messageStatus';
import type {Message} from '../src/model';
const message:Message={id:'notice',dayId:'day',deliveryId:'delivery',name:'Prueba',phone:'+972000000000',language:'es',stage:'way',body:'Prueba',status:'simulated',at:'2026-12-09T10:00:00Z'};
const receipt=(status:ReceiptStatus):Receipt=>({id:'job',client_message_id:message.id,status,error_code:null});

test('real notices never inherit simulated success from the local delivery model',()=>{
 for(const connection of [null,{enabled:false,receipts:[]},{enabled:true,receipts:[]}]){
  const view=messageStatus(message,false,connection);
  assert.equal(view.positive,false);assert.equal(view.retry,false);assert.notEqual(view.label,'Simulado');
 }
 assert.equal(messageStatus(message,true,null).label,'Simulado');
});
test('accepted is not delivered, and uncertain outcomes cannot be retried',()=>{
 for(const status of ['queued','sending','accepted','unknown','cancelled'] as ReceiptStatus[]){
  const view=messageStatus(message,false,{enabled:true,receipts:[receipt(status)]});
  assert.equal(view.positive,false);assert.equal(view.retry,false);
 }
 for(const status of ['delivered','read'] as ReceiptStatus[])assert.equal(messageStatus(message,false,{enabled:true,receipts:[receipt(status)]}).positive,true);
});
test('retry requires a confirmed server rejection and a fresh enabled connection',()=>{
 const failed={enabled:true,receipts:[receipt('failed')]};
 assert.equal(messageStatus(message,false,failed).retry,true);
 assert.equal(messageStatus(message,false,failed,true).retry,false);
 assert.equal(messageStatus(message,false,{...failed,enabled:false}).retry,false);
 assert.equal(messageStatus({...message,status:'failed'},false,{enabled:true,receipts:[]}).retry,false);
 assert.equal(messageStatus({...message,id:'other'},false,failed).retry,false);
});
test('offline receipt retains its last confirmation and explains its age',()=>{
 const view=messageStatus(message,false,{enabled:true,receipts:[receipt('read')]},true);
 assert.equal(view.label,'Leído');assert.match(view.detail!,/última confirmación/);assert.equal(view.retry,false);
});
