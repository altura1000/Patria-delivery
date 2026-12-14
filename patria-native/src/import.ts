import {unzipSync,strFromU8} from 'fflate';
import {XMLParser} from 'fast-xml-parser';
export function parseCSV(text:string):string[][]{const delimiter=text.split(/\r?\n/)[0].split(';').length>text.split(/\r?\n/)[0].split(',').length?';':',';const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(ch===delimiter&&!quoted){row.push(cell);cell='';}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=ch;}if(quoted)throw Error('CSV: hay una comilla sin cerrar.');row.push(cell);if(row.some(Boolean))rows.push(row);return rows;}
const array=(x:any):any[]=>x===undefined?[]:Array.isArray(x)?x:[x];
const decodeXML=(value:string)=>value.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi,(match,entity:string)=>{const named:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};if(!entity.startsWith('#'))return named[entity]??match;const code=entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):Number(entity.slice(1));return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):match;});
const rich=(x:any):string=>typeof x==='string'?decodeXML(x):typeof x==='number'?String(x):x?.t!==undefined?rich(x.t):x?.['#text']!==undefined?rich(x['#text']):x?.r?array(x.r).map(rich).join(''):'';
export function parseXLSX(bytes:Uint8Array):string[][]{
 if(bytes.length>5_000_000)throw Error('Máximo 5 MB por archivo.');let expanded=0;
 const files=unzipSync(bytes,{filter(f){if(!/^xl\/(workbook.xml|_rels\/workbook.xml.rels|sharedStrings.xml|worksheets\/sheet\d+.xml)$/.test(f.name))return false;expanded+=f.originalSize;if(expanded>15_000_000)throw Error('Excel demasiado grande al descomprimir.');return true;}});
 const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false,processEntities:false});const parse=(key:string)=>files[key]?parser.parse(strFromU8(files[key])):null;
 const strings=array(parse('xl/sharedStrings.xml')?.sst?.si).map(rich);
 const book=parse('xl/workbook.xml');const first=array(book?.workbook?.sheets?.sheet)[0];const relations=array(parse('xl/_rels/workbook.xml.rels')?.Relationships?.Relationship);const relation=relations.find(x=>x['@_Id']===first?.['@_r:id']);const target=relation?.['@_Target'];const name=target?(target.startsWith('/')?target.slice(1):'xl/'+target):'xl/worksheets/sheet1.xml';
 const sheet=parse(name);if(!sheet)throw Error('No se encontró la primera hoja de Excel.');
 return array(sheet.worksheet?.sheetData?.row).map(row=>{const values:string[]=[];for(const c of array(row.c)){let col=0;for(const ch of (c['@_r']||'A').replace(/[0-9]/g,''))col=col*26+ch.charCodeAt(0)-64;values[col-1]=c['@_t']==='s'?strings[Number(c.v)]||'':c['@_t']==='inlineStr'?rich(c.is):String(c.v??'');}return values;}).filter(row=>row.some(Boolean));
}
const norm=(s:string)=>(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,'_');
export function mapRows(rows:string[][],id:()=>string=()=>globalThis.crypto.randomUUID()){
 if(rows.length<2||rows.length>501)throw Error('Usa encabezados y entre 1 y 500 clientes.');
 const aliases:Record<string,string>={nombre:'name',cliente:'name',telefono:'phone',ciudad:'city',direccion:'address',departamento:'apartment',piso:'floor',codigo:'code',observaciones:'notes',idioma:'language',consentimiento:'consent',latitud:'lat',longitud:'lng'};
 const fields=rows[0].map(s=>aliases[norm(s)]||norm(s));for(const field of ['name','phone','city','address'])if(!fields.includes(field))throw Error('Falta la columna '+field);
 return rows.slice(1).map((row,i)=>{const c:any={id:id(),deliveryId:id()};fields.forEach((f,j)=>c[f]=row[j]||'');c.language=({espanol:'es',ingles:'en',hebreo:'he'} as any)[norm(c.language)]||c.language||'es';c.consent=['si','true','yes','1'].includes(norm(c.consent));if(c.lat&&c.lng){c.lat=Number(c.lat);c.lng=Number(c.lng);}else{delete c.lat;delete c.lng;}if(!c.name||!c.phone||!c.city||!c.address)throw Error('Fila '+(i+2)+': faltan datos obligatorios.');return c;});
}
