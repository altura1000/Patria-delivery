import {reconcileTracking,trackingView,ESTIMATED_MINUTES,type TrackingSession} from './trackingModel';
// Shared delivery rules; pure data so the model also runs in Hermes.
const clone = <T>(v:T):T => JSON.parse(JSON.stringify(v));
export type Language = 'es'|'he'|'en';
export type Client = {id:string;name:string;phone:string;city:string;address:string;apartment:string;floor:string;code:string;notes:string;language:Language;consent:boolean;consentAt?:string;lat?:number;lng?:number};
export type Delivery = Client & {clientId:string;status:'pending'|'delivered'|'skipped'|'cancelled'|'incident'|'rescheduled';deliveredAt?:string;reason?:string};
export type Day = {id:string;date:string;cities:string;started:boolean;demo:boolean;deliveries:Delivery[]};
export type Stage = 'way'|'next'|'done';
export type Message = {id:string;dayId:string;deliveryId:string;name:string;phone:string;language:Language;stage:Stage;body:string;status:'simulated'|'failed'|'blocked';at:string;error?:string;trackingId?:string};
export type State = {days:Day[];clients:Client[];messages:Message[];templates:Record<Language,Record<Stage,string>>;operations:string[];tracking?:TrackingSession[]};
export type Command = {id:string;type:string;payload:any;at:string};
export const templates:State['templates']={
 es:{way:'¡Hola, [nombre]! 🚗 Ya estamos en camino con tu pedido de Patria. Llegamos en unos [minutos] minutos aproximadamente. Seguí nuestra ubicación mientras vamos a tu entrega: [seguimiento]',next:'¡Hola, [nombre]! Tenemos una entrega antes que la tuya. ¡Ya falta poquito! 🤎',done:'¡Tu pedido de Patria fue entregado con éxito! Muchas gracias por elegirnos. Esperamos que disfrutes tus alfajores. 🇦🇷'},
 he:{way:'שלום [nombre]! 🚗 אנחנו בדרך אליך עם ההזמנה שלך מ־Patria. נגיע בעוד כ־[minutos] דקות, כהערכה בלבד. אפשר לעקוב אחרי המיקום שלנו עד למסירה: [seguimiento]',next:'שלום [nombre]! יש לנו עוד משלוח אחד לפני שלך. עוד מעט מגיעים! 🤎',done:'ההזמנה שלך מ־Patria נמסרה בהצלחה! תודה שבחרת בנו. בתיאבון! 🇦🇷'},
 en:{way:'Hi [nombre]! 🚗 We’re on our way with your Patria order. We expect to arrive in about [minutos] minutes (an estimate). Follow our location until your delivery: [seguimiento]',next:'Hi [nombre]! We have one delivery before yours. Almost there! 🤎',done:'Your Patria order was delivered successfully! Thank you for choosing us. Enjoy your alfajores! 🇦🇷'}};
export function normalizeBrand(state:State):State {
 const next=clone(state);
 for(const language of ['es','he','en'] as Language[])for(const stage of ['way','next','done'] as Stage[]){
  const current=templates[language][stage];
  const oldWay:Record<Language,string>={es:'¡Hola, [nombre]! 🚗 Ya estamos en camino con tu pedido de Patria. ¡Nos vemos pronto!',he:'שלום [nombre]! 🚗 אנחנו בדרך אליך עם ההזמנה שלך מ־Patria. נתראה בקרוב!',en:'Hi [nombre]! 🚗 We’re on our way with your Patria order. See you soon!'};
  const saved=next.templates[language][stage];
  if(saved===current.replaceAll('Patria','PATria') || stage==='way' && [oldWay[language],oldWay[language].replaceAll('Patria','PATria')].includes(saved))next.templates[language][stage]=current;
 }
 return next;
}
export function emptyState():State{return {days:[],clients:[],messages:[],templates:clone(templates),operations:[]};}
export function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export function pending(day:Day){return day.deliveries.filter(d=>d.status==='pending');}
export function demoDay(id:string,date:string):Day {
 const rows=[['Lucía Benítez','Tel Aviv','Rothschild Blvd 45','es',32.065,34.777],['דנה לוי','Tel Aviv','Dizengoff St 120','he',32.082,34.774],['Emma Cohen','Tel Aviv','Ibn Gabirol St 70','en',32.082,34.782],['Martín Gold','Ramat Gan','Bialik St 35','es',32.084,34.813],['נועה כהן','Givatayim','Katznelson St 30','he',32.074,34.809],['Sofía Pérez','Tel Aviv','Herzl St 20','es',32.06,34.77]];
 return {id,date,cities:'Tel Aviv · Ramat Gan · Givatayim',started:false,demo:true,deliveries:rows.map((r,i)=>({id:id+'-'+i,clientId:id+'-client-'+i,name:String(r[0]),phone:'+97200000000'+i,city:String(r[1]),address:String(r[2]),language:r[3] as Language,lat:Number(r[4]),lng:Number(r[5]),apartment:String(i+2),floor:String(i%3+1),code:i===0?'1234#':'',notes:i===0?'Tocar el timbre. Caja de 12 alfajores.':'',consent:true,status:'pending'}))};
}
function message(s:State,day:Day,d:Delivery,stage:Stage,at:string){
 const tracking=stage==='way'?s.tracking?.find(t=>t.dayId===day.id&&t.deliveryId===d.id&&!t.endedAt):undefined;
 const base=[day.id,d.id,stage].join(':');
 const previous=s.messages.find(m=>m.id===base);
 const id=previous&&tracking&&previous.trackingId!==tracking.id?base+':change:'+tracking.id:base;
 if(s.messages.some(m=>m.id===id))return;
 // This release deliberately has no network send path. Real delivery needs explicit activation.
 s.messages.push({id,dayId:day.id,deliveryId:d.id,name:d.name,phone:d.phone,language:d.language,stage,body:s.templates[d.language][stage].replaceAll('[nombre]',d.name).replaceAll('[minutos]',String(ESTIMATED_MINUTES)).replaceAll('[seguimiento]',tracking?'[Vista de seguimiento de prueba]':'[Seguimiento no disponible]'),trackingId:tracking?.id,status:d.consent?'simulated':'blocked',at,error:d.consent?undefined:'Sin consentimiento registrado'});
}
function announce(s:State,day:Day,at:string){if(!day.started)return;const q=pending(day);if(q[0])message(s,day,q[0],'way',at);if(q[1])message(s,day,q[1],'next',at);}
function cleanClient(x:any):Client{
 if(!x||typeof x.name!=='string'||!x.name.trim()||typeof x.city!=='string'||!x.city.trim()||typeof x.address!=='string'||!x.address.trim())throw Error('Nombre, ciudad y dirección son obligatorios.');
 const phone=String(x.phone||'').replace(/[\s()-]/g,'').replace(/^00/,'+').replace(/^0(?=\d{8,9}$)/,'+972');
 if(!/^\+[1-9]\d{7,14}$/.test(phone))throw Error('Usa un teléfono internacional, por ejemplo +972501234567.');
 const c:any={id:String(x.clientId||x.id),phone,language:['es','he','en'].includes(x.language)?x.language:'es',consent:x.consent===true};
 for(const k of ['name','city','address','apartment','floor','code','notes'])c[k]=String(x[k]||'').trim().slice(0,2000);
 if(c.consent)c.consentAt=String(x.consentAt||new Date().toISOString());
 if(Number.isFinite(x.lat)&&Number.isFinite(x.lng)&&Math.abs(x.lat)<=90&&Math.abs(x.lng)<=180){c.lat=x.lat;c.lng=x.lng;}
 return c;
}
export function applyCommand(state:State,c:Command):State{
 if(state.operations.includes(c.id))return state;
 if(!c.id||!Number.isFinite(Date.parse(c.at)))throw Error('Operación inválida.');
 const s=normalizeBrand(state),p=c.payload||{};let day=s.days.find(d=>d.id===p.dayId);
 if(c.type==='demo'){if(!s.days.some(d=>d.id===p.id))s.days.unshift(demoDay(p.id,p.date||today()));}
 else if(c.type==='createDay'){if(!/^\d{4}-\d{2}-\d{2}$/.test(p.date)||!String(p.cities||'').trim())throw Error('Indica la fecha y las ciudades.');if(!s.days.some(d=>d.id===p.id))s.days.unshift({id:p.id,date:p.date,cities:String(p.cities).slice(0,500),demo:false,started:false,deliveries:[]});}
 else if(c.type==='templates'){for(const l of ['es','he','en'] as Language[])for(const k of ['way','next','done'] as Stage[]){const t=p[l]?.[k];if(typeof t!=='string'||!t.trim()||t.length>1024)throw Error('Cada mensaje debe tener entre 1 y 1024 caracteres.');s.templates[l][k]=t;}}
 else if(c.type==='simulateFailure'){const m=s.messages.find(m=>m.id===p.id);if(!m||m.status!=='simulated')throw Error('Solo se simulan fallos de avisos de prueba.');m.status='failed';m.error='Fallo simulado para comprobar el reintento.';}
 else if(c.type==='retry'){const m=s.messages.find(m=>m.id===p.id);if(!m||m.status!=='failed')throw Error('Este mensaje no requiere reintento.');if(m.trackingId&&trackingView(s,m.trackingId,Date.parse(c.at)).status==='ended')throw Error('El seguimiento de esta entrega terminó. No se reenvía un enlace cerrado.');m.status='simulated';m.error=undefined;}
 else {
 if(!day)throw Error('La jornada ya no existe.');
 if(c.type==='edit'){const raw=p.clients?.[0];const d=day.deliveries.find(d=>d.id===raw?.deliveryId);if(!d||d.status==='delivered')throw Error('No se puede editar esta entrega.');const cl=cleanClient(raw);Object.assign(d,cl,{id:raw.deliveryId,clientId:cl.id});const i=s.clients.findIndex(c=>c.id===cl.id);if(i<0)s.clients.push(cl);else s.clients[i]=cl;}
 else if(c.type==='add'){if(!Array.isArray(p.clients)||p.clients.length>500)throw Error('Máximo 500 clientes por importación.');for(const raw of p.clients){const cl=cleanClient(raw);if(!day.deliveries.some(d=>d.id===raw.deliveryId)){day.deliveries.push({...cl,id:raw.deliveryId,clientId:cl.id,status:'pending'});const i=s.clients.findIndex(x=>x.id===cl.id);if(i<0)s.clients.push(cl);else s.clients[i]=cl;}}}
 else if(c.type==='start'){if(!pending(day).length)throw Error('Agrega entregas pendientes.');day.started=true;}
 else if(c.type==='status'){
 const d=day.deliveries.find(x=>x.id===p.id);if(!d)throw Error('Entrega no encontrada.');
 if(d.status==='delivered'||d.status==='rescheduled'){if(p.status!==d.status)throw Error('Una entrega completada o reprogramada no se puede modificar.');}
 else {if(!['delivered','skipped','cancelled','incident','pending','rescheduled'].includes(p.status))throw Error('Estado inválido.');
 if(p.status==='delivered'){if(!day.started)throw Error('Primero inicia el reparto.');d.deliveredAt=c.at;message(s,day,d,'done',c.at);}
 if(p.status==='rescheduled'){if(!/^\d{4}-\d{2}-\d{2}$/.test(p.date)||p.date<=day.date)throw Error('Elige una fecha posterior a esta jornada.');let target=s.days.find(x=>x.id===p.targetId);if(!target){target={id:p.targetId,date:p.date,cities:d.city,demo:day.demo,started:false,deliveries:[]};s.days.push(target);}target.deliveries.push({...d,id:p.newId,status:'pending',deliveredAt:undefined});}
 d.status=p.status;d.reason=String(p.reason||'').slice(0,1000);}}
 else if(c.type==='requeue'){
 const d=day.deliveries.find(x=>x.id===p.id);
 if(!d||!['skipped','incident','cancelled'].includes(d.status))throw Error('Este pedido ya no está disponible para reubicar.');
 const before=p.beforeId?day.deliveries.find(x=>x.id===p.beforeId&&x.status==='pending'):undefined;
 if(p.beforeId&&!before)throw Error('El recorrido cambió. Elegí otra posición.');
 day.deliveries=day.deliveries.filter(x=>x.id!==d.id);d.status='pending';d.reason='';
 if(before)day.deliveries.splice(day.deliveries.findIndex(x=>x.id===before.id),0,d);else day.deliveries.push(d);
 }
 else if(c.type==='reorder'){const ids=p.ids;if(!Array.isArray(ids)||ids.length!==day.deliveries.length||new Set(ids).size!==ids.length||ids.some(id=>!day!.deliveries.some(d=>d.id===id)))throw Error('El recorrido cambió en otro dispositivo. Vuelve a ordenar.');day.deliveries=ids.map(id=>day!.deliveries.find(d=>d.id===id)!);}
 else if(c.type==='trackingStep'){const session=s.tracking?.find(t=>t.id===p.id&&!t.endedAt);const current=pending(day)[0];if(!day.demo||!session||session.deliveryId!==current?.id||!session.position||current.lat===undefined||current.lng===undefined)throw Error('Solo se puede avanzar el seguimiento ficticio de la entrega actual.');session.position={lat:(session.position.lat+current.lat)/2,lng:(session.position.lng+current.lng)/2,at:c.at};}
 else if(c.type==='coords'){for(const v of p.items){const d=day.deliveries.find(d=>d.id===v.id);if(d&&Number.isFinite(v.lat)&&Number.isFinite(v.lng)&&Math.abs(v.lat)<=90&&Math.abs(v.lng)<=180){d.lat=v.lat;d.lng=v.lng;}}}
 else throw Error('Operación desconocida.');
 reconcileTracking(s,day,c);
 announce(s,day,c.at);
 }
 s.operations.push(c.id);return s;
}
export function optimize(day:Day):string[]{
 const q=pending(day);if(q.some(d=>d.lat===undefined||d.lng===undefined))throw Error('Ubica todas las entregas pendientes en el mapa primero.');
 if(q.length<3)return day.deliveries.map(d=>d.id);
 const ordered=[q.shift()!];while(q.length){const last=ordered.at(-1)!;const distance=(d:Delivery)=>Math.pow((d.lat!-last.lat!)*111,2)+Math.pow((d.lng!-last.lng!)*94,2);q.sort((a,b)=>distance(a)-distance(b));ordered.push(q.shift()!);}
 let i=0;return day.deliveries.map(d=>d.status==='pending'?ordered[i++].id:d.id);
}
