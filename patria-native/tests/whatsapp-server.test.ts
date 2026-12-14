import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {URL} from 'node:url';import {PGlite} from '@electric-sql/pglite';import {applyCommand,emptyState} from '../src/model';
test('Postgres outbox deduplicates stages, waits for GPS, rejects stale jobs and prevents uncertain retries',async()=>{
 const db=new PGlite();const business='33333333-3333-4333-8333-333333333333',user='11111111-1111-4111-8111-111111111111';let sequence=0;
 try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 for(const file of ['001_native_sync.sql','002_delivery_tracking.sql','003_whatsapp_outbox.sql'])await db.exec(readFileSync(new URL('../backend/'+file,import.meta.url),'utf8'));
 await db.query('insert into auth.users values($1)',[user]);await db.query('insert into patria_business(id,name) values($1,$2)',[business,'Patria']);await db.query('insert into patria_members values($1,$2)',[business,user]);
 let state=applyCommand(emptyState(),{id:'setup',type:'demo',payload:{id:'day',date:'2026-12-09'},at:new Date().toISOString()});state.days[0].demo=false;
 await db.query('insert into patria_state(business_id,payload) values($1,$2)',[business,JSON.stringify(state)]);
 assert.equal((await db.query('select * from patria_whatsapp_outbox')).rows.length,0);
 await db.query('insert into patria_messaging_settings(business_id,enabled,enabled_at) values($1,true,now())',[business]);
 const change=async(type:string,payload:unknown)=>{state=applyCommand(state,{id:'command-'+(++sequence),type,payload,at:new Date().toISOString()});await db.query('update patria_state set payload=$2 where business_id=$1',[business,JSON.stringify(state)]);};
 await change('start',{dayId:'day'});await change('start',{dayId:'day'});
 assert.equal((await db.query('select * from patria_whatsapp_outbox')).rows.length,2);
 const claim=async()=> (await db.query<{job:any}>('select patria_wa_claim($1) as job',[business])).rows[0].job;
 const next=await claim();assert.equal(next.stage,'next');assert.equal(await claim(),null);
 await db.query("select patria_wa_finish($1,$2,'unknown',null,'ACK_UNKNOWN')",[next.id,next.claim_id]);assert.equal(await claim(),null);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec('set role authenticated');
 await assert.rejects(db.query('select patria_wa_claim($1)',[business]),/permission denied/);
 await assert.rejects(db.query('select patria_whatsapp_retry($1)',[next.id]),/resultado incierto/);
 await db.exec('reset role');
 await db.query("select patria_wa_receipt($1,$2,'wamid.next','delivered',now(),null)",[business,next.claim_id]);
 await db.query("select patria_wa_receipt($1,$2,'wamid.next','sent',now()-interval '1 second',null)",[business,next.claim_id]);
 assert.equal((await db.query<{status:string}>('select status from patria_whatsapp_outbox where id=$1',[next.id])).rows[0].status,'delivered');
 await db.exec('update patria_tracking set lat=32.07,lng=34.78,accuracy=20,received_at=now(),observed_at=now()');
 const first=await claim();assert.equal(first.stage,'way');assert(first.tracking_token);
 await change('status',{dayId:'day',id:'day-0',status:'delivered'});
 const preflight=await db.query<{ok:boolean}>('select patria_wa_preflight($1,$2) as ok',[first.id,first.claim_id]);assert.equal(preflight.rows[0].ok,false);
 await db.query("select patria_wa_finish($1,$2,'cancelled',null,'NO_LONGER_CURRENT')",[first.id,first.claim_id]);
 assert.equal((await db.query('select * from patria_whatsapp_outbox')).rows.length,5);
 await change('status',{dayId:'day',id:'day-0',status:'delivered'});assert.equal((await db.query('select * from patria_whatsapp_outbox')).rows.length,5);
 const failed=await claim();assert(failed);
 await db.query("select patria_wa_finish($1,$2,'failed',null,'META_132001')",[failed.id,failed.claim_id]);
 await db.exec('set role authenticated');await db.query('select patria_whatsapp_retry($1)',[failed.id]);await db.exec('reset role');
 let retry=await claim();if(retry.id!==failed.id){await db.query("select patria_wa_finish($1,$2,'cancelled',null,'TEST')",[retry.id,retry.claim_id]);retry=await claim();}
 assert.equal(retry.id,failed.id);assert.notEqual(retry.claim_id,failed.claim_id);
 await db.query("select patria_wa_receipt($1,$2,'wamid.old','failed',now(),'OLD_ATTEMPT')",[business,failed.claim_id]);
 assert.equal((await db.query<{status:string}>('select status from patria_whatsapp_outbox where id=$1',[retry.id])).rows[0].status,'sending');
 await db.query("select patria_wa_receipt($1,$2,'wamid.retry','delivered',now(),null)",[business,retry.claim_id]);
 assert.equal((await db.query<{status:string}>('select status from patria_whatsapp_outbox where id=$1',[retry.id])).rows[0].status,'delivered');
 await db.query('update patria_messaging_settings set enabled=false where business_id=$1',[business]);assert.equal(await claim(),null);
 }finally{await db.close();}
});
