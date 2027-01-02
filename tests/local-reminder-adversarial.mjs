import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
const source=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const fn=name=>{const start=source.indexOf('function '+name+'(');assert.ok(start>=0,name);return source.slice(start,source.indexOf('\n}',start)+2);};
if(process.argv[2]==='zone'){
 const box={};vm.createContext(box);vm.runInContext(['normalizeNativeNotificationSettings','getNextWaveNotificationRequests','dateKey'].map(fn).join('\n')+'\nfunction getDailyHabitStats(){return {scheduledCount:1,doneCount:0}}',box);
 for(const [y,m,d,clock] of [[2026,2,7,'02:30'],[2026,9,24,'01:30'],[2026,10,1,'01:30'],[2026,11,31,'23:59'],[2026,8,26,'02:30'],[2026,3,4,'02:30']]){
  const rows=JSON.parse(vm.runInContext(`JSON.stringify(getNextWaveNotificationRequests({enabled:true,time:'${clock}'},[],{},{},new Date(${y},${m},${d},0),14))`,box));
  const ids=new Set();for(const row of rows){const on=row.schedule.on;assert.ok(on,'calendar payload');assert.equal(row.schedule.repeats,false);assert.equal(row.schedule.at,undefined);assert.equal(on.hour,Number(clock.slice(0,2)));assert.equal(on.minute,Number(clock.slice(3)));assert.equal(on.second,0);assert.equal(Object.keys(on).sort().join(','),'day,hour,minute,month,second,year');assert.ok(!ids.has(row.id));ids.add(row.id);const at=new Date(on.year,on.month-1,on.day,on.hour,on.minute);assert.equal(at.getHours(),on.hour,'gap is skipped not normalized');assert.equal(at.getDate(),on.day);assert.equal(row.id,100000000+on.year*10000+on.month*100+on.day);}
  if(process.env.TZ==='America/New_York'&&m===2)assert.equal(rows.length,13,'NY gap omitted');
 }
 console.log(process.env.TZ+' calendar/DST/date-boundary PASS');process.exit(0);
}
for(const TZ of ['America/New_York','America/Los_Angeles','Europe/London','Pacific/Auckland','Australia/Lord_Howe','Pacific/Kiritimati','Pacific/Honolulu']){const r=spawnSync(process.execPath,[process.argv[1],'zone'],{env:{...process.env,TZ},encoding:'utf8'});assert.equal(r.status,0,r.stderr);process.stdout.write(r.stdout);}
const section=source.slice(source.indexOf('function normalizeNativeNotificationSettings('),source.indexOf('\nfunction saveState('));
let pending=new Map([[44,{id:44}],[120261001,{id:120261001,schedule:{at:'legacy'}}]]),permission='granted',active=0,maxActive=0,requestPermission=0,schedules=0,fail=false,gate=null;
const storage=new Map([['wavelength_native_notification_ids','corrupt']]);
const bridge={getPending:async()=>({notifications:[...pending.values()]}),checkPermissions:async()=>({display:permission}),requestPermissions:async()=>{requestPermission++;return{display:permission}},cancel:async({notifications})=>{for(const r of notifications)pending.delete(r.id)},schedule:async({notifications})=>{active++;maxActive=Math.max(active,maxActive);schedules++;try{if(gate)await gate;for(const [i,r]of notifications.entries()){pending.set(r.id,JSON.parse(JSON.stringify(r)));if(fail&&i===0){fail=false;throw Error('partial add')}}}finally{active--}}};
const box={window:{WavelengthNative:{isNative:true,notifications:bridge}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{getElementById:()=>null},HABITS:[],ALL_HABITS:[],habitCatalogState:{customDefinitions:[],status:[]},state:{done:{},progress:{}},setTimeout,clearTimeout,formatSystemClockTime:x=>x,getDailyHabitStats:()=>({scheduledCount:1,doneCount:0})};vm.createContext(box);vm.runInContext(['isValidDateKey','isHabitActiveOnDate','getHabitsActiveOnDate'].map(fn).join('\n')+'\n'+section+'\n'+fn('dateKey'),box);
const run=s=>vm.runInContext(s,box);const now='new Date(2026,5,15,0)';run("nativeNotificationSettings={enabled:true,time:'13:00'}");
await run(`syncNativeNotifications(${now})`);assert.equal(pending.size,15);assert.ok(pending.has(44));assert.equal(requestPermission,0);
let release;gate=new Promise(r=>release=r);const first=run(`syncNativeNotifications(${now})`);while(active===0)await new Promise(r=>setTimeout(r,0));run("nativeNotificationSettings={enabled:true,time:'14:15'}");const latest=run(`syncNativeNotifications(${now})`);gate=null;release();await Promise.all([first,latest]);assert.equal(maxActive,1);for(const r of pending.values())if(r.id!==44)assert.equal(r.schedule.on.minute,15);
gate=new Promise(r=>release=r);const adding=run(`syncNativeNotifications(${now})`);while(active===0)await new Promise(r=>setTimeout(r,0));run('nativeNotificationSettings.enabled=false');const disabling=run(`syncNativeNotifications(${now})`);gate=null;release();await Promise.all([adding,disabling]);assert.deepEqual([...pending.keys()],[44],'disable removes orphan/stale adds');
run('nativeNotificationSettings.enabled=true');fail=true;await run(`syncNativeNotifications(${now})`);assert.equal(pending.size,15,'partial failure retries and reads back');
permission='denied';const before=schedules;await run(`syncNativeNotifications(${now})`);assert.equal(schedules,before);assert.deepEqual([...pending.keys()],[44]);assert.equal(requestPermission,0);
console.log('serialized time-edit/disable/partial-add/pending-recovery/denied PASS');
