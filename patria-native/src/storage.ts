import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type {Storage,Snapshot} from './engine';
export async function openStorage(scope:string):Promise<Storage>{
 const name='patria_'+scope.replace(/[^a-zA-Z0-9_-]/g,'_');const secretName=name+'_key';
 let key=await SecureStore.getItemAsync(secretName);if(!key){key=Array.from(await Crypto.getRandomBytesAsync(32)).map(b=>b.toString(16).padStart(2,'0')).join('');await SecureStore.setItemAsync(secretName,key,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});}
 const db=SQLite.openDatabaseSync(name+'.db');db.execSync(`PRAGMA key = '${key}';`);db.execSync('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS app_snapshot(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL);');
 return {read(){const row=db.getFirstSync<{payload:string}>('SELECT payload FROM app_snapshot WHERE id=1');return row?JSON.parse(row.payload):null;},write(snapshot:Snapshot){db.runSync('INSERT INTO app_snapshot(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',JSON.stringify(snapshot));}};
}
