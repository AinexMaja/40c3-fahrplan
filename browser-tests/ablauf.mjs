// Kompletter Durchlauf im echten Browser: drei Personen, zwei Geräte, offline, Änderungen, Admin.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, SHOTS as out, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), raw = feed.raw;
let srv = await startServer(feed);
const { env, dataDir } = srv;
const start = async () => { srv = await startServer(feed, dataDir); };
const errs = [];
process.on('uncaughtException', async (e) => {
  console.error(e.stack.slice(0, 1500), errs); srv.kill();
  let n = 0; for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/fehler-${n++}.png` }).catch(() => {});
  process.exit(1);
});
const cli=(...a)=>execFileSync('node',['server/admin.js',...a],{cwd:ROOT,env}).toString().trim();
const link=cli('einladung'); console.log(link);
const b=await chromium.launch();
const step=(m)=>console.log('ok:',m);
async function person(name,opt={}){ const c=await b.newContext({viewport:{width:390,height:844},locale:'de-DE',colorScheme:'dark',...opt}); const p=await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror',e=>errs.push(name+': '+e.message)); p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push(name+': '+m.text())}); return p;}
async function reg(p,name){ await p.goto(link); await p.fill('input[name=name]',name); await p.click('form[data-form=register] button'); await p.waitForSelector('#modal .code'); const code=await p.innerText('#modal p.code'); await p.click('#modal [data-act=modal-close]'); return code;}
const x=await person('xenia',{viewport:{width:1280,height:860}}), a=await person('anna'), c=await person('cem',{colorScheme:'light'});
const code=await reg(x,'xenia'); await reg(a,'anna'); await reg(c,'cem'); step('Registrierung');
await a.goto('http://localhost:4000/#/plan'); await a.waitForSelector('.card'); await a.screenshot({path:out+'/1-plan.png'});
// Favoriten: 1x öffentlich, 1x privat über Toast
const cards=a.locator('.card'); const pubTitle=await cards.nth(0).locator('h3').innerText(), privTitle=await cards.nth(3).locator('h3').innerText();
const pubId=(await cards.nth(0).locator('h3 a').getAttribute('href')).split('/')[2], privId=(await cards.nth(3).locator('h3 a').getAttribute('href')).split('/')[2];
await cards.nth(0).locator('.fav').click(); await a.waitForSelector('.card.is-public'); await cards.nth(3).locator('.fav').click(); await a.click('#toast [data-act=set]'); await a.waitForSelector('.card.is-private');
await a.screenshot({path:out+'/2-favs.png'}); step('Favoriten');
// Anfrage
await x.goto('http://localhost:4000/#/freunde'); await x.fill('#pq','nn'); await x.waitForSelector('.hits [data-name=anna]'); await x.screenshot({path:out+'/18-suche.png'}); await x.click('.hits [data-name=anna]'); await x.waitForSelector('text=Offene Anfragen von dir');
await a.reload(); await a.goto('http://localhost:4000/#/freunde'); await a.waitForSelector('[data-do=accept]'); await a.screenshot({path:out+'/3-anfrage.png'}); await a.click('[data-do=accept]'); await a.waitForSelector('text=Plan ansehen');
// Plan von Freunden: Kalender oder Liste wie in „Mein Plan", ohne Empfehlungen und Import
const inStore=(p,f,x)=>p.evaluate(`import('/store.js').then((m)=>(${f})(m,${JSON.stringify(x??null)}))`), some=raw.schedule.events.slice(20,23).map((e)=>e.guid);
await inStore(x,async(m,l)=>{for(const id of l) await m.setFav(id,'public'); await m.sync();},some); await inStore(a,(m)=>m.sync());
await a.goto('http://localhost:4000/#/freunde/xenia'); await a.waitForSelector('.cal .tile'); assert.equal(await a.locator('.planbar button').count(),2); assert.equal(await a.locator('.imp').count(),0); assert.equal(await a.locator('.rail').count(),0); await a.screenshot({path:out+'/3-freund-kalender.png'});
await a.click('.planbar [data-v=list]'); await a.waitForSelector('.slot .card'); assert.equal(await a.locator('.cal').count(),0); assert.equal(await a.locator('.pals').count(),0); await a.click('.planbar [data-v=calendar]'); await a.waitForSelector('.cal');
await inStore(x,async(m,l)=>{for(const id of l) await m.setFav(id,''); await m.sync();},some); await inStore(a,(m)=>m.sync()); await a.goto('http://localhost:4000/#/freunde'); step('Plan von Freunden als Kalender und Liste');
await a.waitForTimeout(6500); // Sync-Verzögerung
await x.reload(); await x.waitForSelector('text=Plan ansehen (1)'); await x.click('text=Plan ansehen (1)'); await x.waitForSelector('.card');
assert.deepEqual(await x.locator('.card h3').allInnerTexts(),[pubTitle]); step('Freundin sieht nur öffentlichen Favoriten');
// Datenbank enthält die private ID nirgends
const db=new DatabaseSync(dataDir+'/fahrplan.db',{readOnly:true});
assert.equal(db.prepare('select count(*) n from favs where event=?').get(privId).n,0); assert.ok(!db.prepare('select priv from users where name=?').get('anna').priv.includes(privId)); step('Server kennt privaten Favoriten nicht');
// zweites Gerät
const a2=await person('anna2'); const acode=await (async()=>{await a.goto('http://localhost:4000/#/konto'); await a.click('[data-act=code]'); await a.screenshot({path:out+'/4-code.png'}); const k=await a.innerText('#modal p.code'); await a.click('#modal [data-act=modal-close]'); return k;})();
await a2.goto('http://localhost:4000/#verbinden='+acode); await a2.click('[data-act=modal-ok]'); await a2.waitForSelector('text=Hallo, anna'); await a2.goto('http://localhost:4000/#/mein'); await a2.waitForSelector('.card.is-private'); assert.equal(await a2.locator('.card').count(),2); step('Zweites Gerät inkl. privat');
// Detail, zurück
await x.goto('http://localhost:4000/#/plan'); await x.waitForSelector('.card'); await x.locator('.card').nth(0).locator('h3 a').click(); await x.waitForSelector('#detail[open] .md'); const hl=await x.locator('#detail .links a',{hasText:'Hub'}).getAttribute('href'); assert.match(hl,/^https:\/\/events\.ccc\.de\/\/congress\/2026\/hub\/de\/event\/40c3-/); console.log(hl); await x.screenshot({path:out+'/5-detail-desktop.png'}); await x.click('#detail [data-act=set][data-v=public]'); await x.waitForSelector('#detail [data-v=public][aria-pressed=true]'); await x.click('#detail [data-act=set][data-v=public]'); await x.waitForSelector('#detail [data-v=public][aria-pressed=false]'); assert.equal(await x.locator('#detail [data-act=set]').count(),2); await x.click('#detail [data-act=set][data-v=public]'); await x.waitForSelector('#detail [data-v=public][aria-pressed=true]'); await x.click('#detail [data-act=close]'); await x.waitForFunction(()=>!document.querySelector('#detail').open&&location.hash==='#/plan'); step('Detail + zurück');
// Nachts zählt noch der Kongresstag davor, angezeigt und geteilt wird aber das echte Datum
const nacht=await person('nacht'); await nacht.addInitScript(()=>{navigator.share=async(d)=>{window.shared=d.text}}); const late=raw.schedule.events.find((e)=>e.title==='Zwillingswelten');
await nacht.goto('http://localhost:4000/#/talk/'+late.guid); await nacht.waitForSelector('#detail[open] .when'); assert.match(await nacht.innerText('#detail .when'),/^Tag 1 · \S+ 28\.12\., 00:15/);
await nacht.evaluate((id)=>{const x=document.createElement('button');x.dataset.act='share';x.dataset.id=id;document.querySelector('#detail').append(x);x.click()},late.guid); await nacht.waitForFunction(()=>window.shared); assert.match(await nacht.evaluate(()=>window.shared),/Tag 1 · \S+ 28\.12\., 00:15/); await nacht.context().close(); step('Nachttermin mit echtem Datum');
await x.click('#fbtn'); await x.click('[data-act=track][data-v=sos]'); await x.waitForTimeout(200); assert.ok(await x.locator('.tile').count()>50); await x.screenshot({path:out+'/6-filter.png'}); await x.click('[data-act=clear]');
await x.fill('#q','sicherheitslucke'); await x.waitForSelector('text=an allen Tagen'); assert.ok(await x.locator('.card').count()>0); await x.fill('#q',''); step('Suche'); await x.waitForSelector('.grid'); await x.screenshot({path:out+'/14-grid.png'}); await x.evaluate(()=>{const g=document.querySelector('.grid');g.scrollTop=700;g.scrollLeft=900}); await x.waitForTimeout(200); await x.screenshot({path:out+'/15-grid-scroll.png'}); await x.evaluate(()=>{const t=document.querySelectorAll('.tile')[30];t.querySelector('.fav').click()}); await x.waitForTimeout(300); assert.deepEqual(await x.evaluate(()=>{const g=document.querySelector('.grid');return[g.scrollLeft,g.scrollTop]}),[900,700]); await x.selectOption('[data-filter=rec]','0'); await x.waitForTimeout(200); assert.equal(await x.locator('.tile .rec[aria-label^=Wird]').count(),0); assert.ok(await x.locator('.tile .rec').count()>20); await x.selectOption('[data-filter=rec]','1'); await x.waitForTimeout(200); await x.screenshot({path:out+'/17-rec.png'}); await x.selectOption('[data-filter=rec]',''); await x.goto('http://localhost:4000/#/mein'); await x.waitForTimeout(300); await x.screenshot({path:out+'/16-mein.png'}); await x.goto('http://localhost:4000/#/plan'); step('Raumplan, Scrollposition bleibt');
// Offline mit Neustart
await a2.waitForFunction(()=>navigator.serviceWorker.controller); await a2.waitForTimeout(800); await a2.context().setOffline(true); await a2.goto('http://localhost:4000/#/plan'); await a2.reload(); await a2.waitForSelector('.card'); await a2.waitForSelector('text=Offline');
await a2.locator('.card').nth(6).locator('.fav').click(); await a2.waitForTimeout(300); await a2.reload(); await a2.waitForSelector('.card'); await a2.screenshot({path:out+'/7-offline.png'}); step('Offline-Start');
// Änderungen, während offline
const E=raw.schedule.events; const p0=E.find(e=>e.guid===pubId); p0.start=p0.start.replace(/T..:/,'T21:'); p0.end=p0.end.replace(/T..:/,'T22:'); p0.room=null; p0.location={name:'Saal der Wünsche'};
const gone=E.findIndex(e=>e.guid===privId); E.splice(gone,1); E.push({...E[50],guid:'11111111-1111-4111-8111-111111111111',title:'<img src=x onerror=alert(1)> Ganz neue Session'});
await a2.waitForTimeout(4000); await a2.context().setOffline(false); await a2.reload(); await a2.waitForSelector('#modal[open] .changes'); await a2.screenshot({path:out+'/8-aenderungen.png'}); 
const t=await a2.innerText('#modal'); assert.match(t,/Gestrichen/i); assert.match(t,/Neu/i); assert.match(t,/Saal der Wünsche/); await a2.click('#modal [data-act=modal-close]'); await a2.waitForTimeout(300); await a2.reload(); await a2.waitForTimeout(1500); assert.equal(await a2.locator('#modal[open]').count(),0); step('Änderungs-Popup genau einmal'); await a2.click('[aria-label="Suche und Filter"]'); await a2.waitForSelector('#tools',{state:'visible'}); await a2.waitForSelector('.panel'); await a2.screenshot({path:out+'/19-filter-mobil.png'}); await a2.locator('.grid .tile').nth(1).click({position:{x:20,y:20}}); await a2.waitForSelector('#tools',{state:'hidden'}); assert.equal(await a2.locator('#detail[open]').count(),0); const cols=await a2.evaluate(()=>[...document.querySelectorAll('.room')].slice(0,3).map(r=>r.getBoundingClientRect()).map(r=>[r.left,r.right])); assert.ok(Math.abs(cols[0][0]+2*(cols[0][1]-cols[0][0])-390)<1.5,JSON.stringify(cols)); step('Filter klappt zu, genau zwei Spalten');
await a2.goto('http://localhost:4000/#/aenderungen'); await a2.waitForSelector('.changes li'); assert.equal(await a2.locator('.changes li').count(),3); await a2.screenshot({path:out+'/9-verlauf.png'}); await a2.goto('http://localhost:4000/#/mein'); await a2.waitForTimeout(200); await a2.goto('http://localhost:4000/#/aenderungen'); await a2.waitForSelector('text=Nichts Neues'); await a2.click('[data-act=older]'); assert.equal(await a2.locator('.changes li').count(),3); step('Änderungen nur seit letztem Blick');
await a2.goto('http://localhost:4000/#/mein'); await a2.waitForSelector('text=Gestrichen'); await a2.screenshot({path:out+'/10-mein.png'}); await a2.waitForTimeout(6500);
await a.reload(); await a.goto('http://localhost:4000/#/mein'); await a.waitForTimeout(1500); if(await a.locator('#modal[open]').count()) await a.click('#modal [data-act=modal-close]'); assert.equal(await a.locator('.card').count(),3); step('Offline-Favorit synchronisiert');
// Server aus: direkt vom CCC (abgefangen)
srv.kill(); await a.waitForTimeout(500); await a.context().route('https://fahrplan.events.ccc.de/**',r=>r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(raw)}));
E.push({...E[51],guid:'22222222-2222-4222-8222-222222222222',title:'Neu ohne Server'}); await a.reload(); await a.waitForSelector('text=Neu ohne Server'); await a.click('#modal [data-act=modal-close]'); assert.equal(await a.locator('.tag.warn').count(),0); step('Fallback direkt vom CCC');
await start(); await a.waitForTimeout(1500); await a.reload(); await a.waitForTimeout(1500); assert.equal(await a.locator('#modal[open]').count(),0); step('Server zurück: keine doppelte Meldung');
// Andere Geräte abmelden
await a.goto('http://localhost:4000/#/konto'); await a.click('[data-act=rotate]'); await a.click('[data-act=modal-ok]'); await a.waitForSelector('#modal p.code'); assert.notEqual(await a.innerText('#modal p.code'),acode); await a.click('#modal [data-act=modal-close]'); await a2.goto('http://localhost:4000/#/konto'); await a2.reload(); await a2.waitForSelector('text=Dieses Gerät ist abgemeldet'); await a.reload(); await a.waitForSelector('text=Hallo, anna'); step('Andere Geräte abmelden');
// Admin
assert.match(cli('admin','xenia'),/jetzt Admin/); await x.goto('http://localhost:4000/#/konto'); await x.reload(); await x.waitForTimeout(1200); if(await x.locator('#modal[open]').count()) await x.click('#modal [data-act=modal-close]'); await x.click('text=Konten und Registrierung'); await x.waitForSelector('[data-act=kick]'); await x.screenshot({path:out+'/11-admin.png'}); await x.click('[data-act=kick][data-name=cem]'); await x.click('[data-act=modal-ok]'); await x.waitForSelector('text=2 Konten'); assert.notEqual(cli('einladung'),link); await c.goto('http://localhost:4000/#/freunde'); await c.reload(); await c.waitForSelector('text=Dieses Gerät ist abgemeldet'); await c.screenshot({path:out+'/12-hell.png'}); await c.goto('http://localhost:4000/#/plan'); await c.waitForSelector('.card'); await c.waitForTimeout(500); if(await c.locator('#modal[open]').count()) await c.click('#modal [data-act=modal-close]'); await c.screenshot({path:out+'/13-hell-plan.png'}); step('Admin entfernt Konto');
// Registrierung für alle öffnen und wieder schließen
await x.screenshot({path:out+'/20-geschlossen.png'}); await x.click('[role=switch][aria-checked=false]'); await x.waitForSelector('[role=switch][aria-checked=true]'); assert.ok(!(await x.locator('#list').textContent()).includes('Einladungslink')); await x.waitForTimeout(300); await x.screenshot({path:out+'/21-offen.png'});
const d=await person('dora'); await d.goto('http://localhost:4000/#/konto'); await d.waitForSelector('text=nur einen Spitznamen'); assert.equal(await d.locator('input[name=invite]').count(),0); await d.fill('input[name=name]','dora'); await d.click('form[data-form=register] button'); await d.waitForSelector('#modal .code'); await d.context().close();
await x.click('[role=switch]'); await x.waitForSelector('[role=switch][aria-checked=false]'); await x.waitForSelector('text=Einladungslink'); const f=await person('emil'); await f.goto('http://localhost:4000/#/konto'); await f.waitForSelector('input[name=invite]'); await f.context().close(); step('Registrierung öffnen und schließen');
for(const p of [a,x]){ const o=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth); assert.ok(o<=0,'overflow '+o); }
assert.deepEqual(errs,[]); await b.close(); srv.kill(); process.exit(0);
