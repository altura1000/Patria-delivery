import {URL} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {he,translate,localeFor} from '../src/i18n';
import {en} from '../src/en';
import {readFileSync} from 'node:fs';
test('every translated interface string is available in English and Hebrew',()=>{
 assert.deepEqual(Object.keys(he).filter(key=>!en[key]),[]);
 assert.deepEqual(Object.keys(en).filter(key=>!he[key]),[]);
});
test('English includes errors, notifications and parameterized import messages',()=>{
 assert.equal(translate('en','Falta la columna phone'),'Missing column phone');
 assert.equal(translate('en','Fila 7: faltan datos obligatorios.'),'Row 7: required data is missing.');
 assert.equal(translate('es','Saltear pedido'),'Saltear pedido');
 assert.equal(translate('en','Saltear pedido'),'Skip delivery');
 assert.equal(localeFor('en'),'en-US');assert.equal(localeFor('he'),'he-IL');
});
test('all model/import/location validation errors have translations',()=>{
 for(const file of ['model.ts','import.ts','liveTracking.ts']){
  const source=readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
  for(const [,key] of source.matchAll(/throw Error\('([^']+)'\)/g))assert.ok(en[key],file+': '+key);
 }
 const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 assert.ok(!app.includes('Un poquito de Argentina'));
 for(const [,key] of app.matchAll(/\bt\('([^']+)'\)/g))assert.ok(en[key],key);
});
