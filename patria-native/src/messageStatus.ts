import type {Message} from './model';

export type ReceiptStatus='queued'|'sending'|'accepted'|'delivered'|'read'|'failed'|'unknown'|'cancelled';
export type Receipt={id:string;client_message_id:string;status:ReceiptStatus;error_code:string|null};
export type MessageConnection={enabled:boolean;receipts:Receipt[]};
const labels:Record<ReceiptStatus,string>={queued:'En cola',sending:'Enviando',accepted:'Aceptado por WhatsApp',delivered:'Recibido por el cliente',read:'Leído',failed:'No se pudo enviar',unknown:'Envío sin confirmar',cancelled:'Aviso cancelado'};

// A local intent is never proof that WhatsApp received or delivered a message.
export function messageStatus(message:Message,demo:boolean,connection:MessageConnection|null,unavailable=false){
 if(demo)return {label:message.status==='simulated'?'Simulado':message.status==='blocked'?'Bloqueado':'Incidencia',positive:message.status==='simulated',retry:message.status==='failed',jobId:undefined as string|undefined,detail:message.error};
 const receipt=connection?.receipts.find(r=>r.client_message_id===message.id);
 if(receipt)return {label:labels[receipt.status],positive:['delivered','read'].includes(receipt.status),retry:receipt.status==='failed'&&!unavailable&&connection?.enabled===true,jobId:receipt.id,detail:receipt.status==='unknown'?'No se reenvía automáticamente para evitar mensajes duplicados.':unavailable?'No se pudo actualizar el estado. Se muestra la última confirmación.':receipt.error_code?`Código: ${receipt.error_code}`:undefined};
 return {label:message.status==='blocked'?'Bloqueado':unavailable?'Estado sin actualizar':!connection?'Consultando estado':!connection.enabled?'WhatsApp desactivado':'Sin envío confirmado',positive:false,retry:false,jobId:undefined as string|undefined,detail:message.status==='blocked'?message.error:undefined};
}
