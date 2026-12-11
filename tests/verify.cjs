const E=require('../game/engine.js'), D=require('../game/levels.js');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const results=[]; const routes=[];
function check(name,fn){try{fn();results.push({name,passed:true});console.log('PASS',name)}catch(e){results.push({name,passed:false,error:e.message});console.error('FAIL',name,e.message)}}
const [a,b]=D.levels;
const steps=(s,m)=>{for(const c of m)E.tick(s,({U:'up',D:'down',L:'left',R:'right',W:null})[c]);return s};
check('10 задач, 5 отсеков, 10 записей',()=>{assert.equal(D.levels.length,10);assert.equal(D.chapters.length,5);assert.equal(D.levels.flatMap(l=>l.logs).length,10)});
check('12 секунд = 60 шагов по 0,2 секунды, 3 эха',()=>{assert.equal(E.CYCLE_TICKS,60);assert.equal(E.TICK_SECONDS,0.2);assert.equal(E.CYCLE_SECONDS,12);assert.equal(E.MAX_ECHOES,3)});
check('Ранняя запись дополнена до конца цикла',()=>{let s=steps(E.createState(a),'UUUR');E.commitEcho(s);assert.equal(s.tick,0);assert.equal(s.echoes[0].frames.length,61);assert.deepEqual(s.echoes[0].frames[60],{x:3,y:3});steps(s,'WWWW');assert.equal(s.plates.post,true)});
check('Четвертая ручная запись отклоняется',()=>{let s=E.createState(a);for(let i=0;i<3;i++)E.commitEcho(s);E.tick(s,'up');E.commitEcho(s);assert.equal(s.echoes.length,3);assert.equal(s.tick,1);assert.equal(s.lastEvent.type,'echo-limit')});
check('Автоматическое завершение записывает эхо',()=>{let s=E.createState(a);steps(s,'W'.repeat(60));assert.equal(s.tick,0);assert.equal(s.echoes.length,1);assert.equal(s.cycles,2)});
check('Сброс цикла не добавляет эхо, X удаляет последнее',()=>{let s=E.createState(a);E.commitEcho(s);E.restartCycle(s);assert.equal(s.echoes.length,1);E.undoEcho(s);assert.equal(s.echoes.length,0);assert.equal(s.tick,0)});
check('Плита и шлюз активируются копией',()=>{let s=steps(E.createState(a),'UUUR');E.commitEcho(s);steps(s,'WWWW');assert.equal(s.doorOpen[a.doors[0].id],true)});
check('Энергия передается через эхо',()=>{let s=steps(E.createState(b),'UURRR');E.commitEcho(s);steps(s,'WWWWW');assert.equal(s.receiverPowered['gate-power'],true)});
check('Источник с импульсом меняет состояние',()=>{let src=D.levels[4].sources[0];assert.equal(E.sourceActive(src,0),true);assert.equal(E.sourceActive(src,10),false);assert.equal(E.sourceActive(src,20),true)});
check('Полный сброс очищает эхо и заряд',()=>{let s=E.createState(D.levels[4]);E.commitEcho(s);s=E.resetState(s.level);assert.equal(s.echoes.length,0);assert.equal(s.latched.memory,false);assert.equal(s.charge.memory,0)});
// Fixed echo recordings from the in-game hints. Search only the last cycle, using actual engine transitions.
const recordings=[['UUUR'],['UURRR'],['ULLLL','URRRR'],['URRR','URRRUUU'],[],['LLDDDD'],['UUUUUU','UUUUUURRR','UUUUUURRRRRR'],['UUUUUURRR','UUUUUURRRRRR','UUUUUURRRRRRRRR'],['UUUUUUU','UUUUUUULLL','UUUUUUURRR'],['RRR','RRRUUU','RRRUUURRR']];
function clone(s){return {...s,player:{...s.player},recording:s.recording.slice(),echoes:s.echoes.slice(),latched:{...s.latched},charge:{...s.charge},collectedLogs:{...s.collectedLogs},events:[],trace:[]}}
function solve(l,i){let s=E.createState(l);for(const route of recordings[i]){steps(s,route);E.commitEcho(s)}let queue=[{s,route:''}],head=0;let seen=new Set();while(head<queue.length){const v=queue[head++];if(v.s.status==='won')return v.route;if(v.s.tick>=59)continue;for(const c of 'UDLRW'){const n=clone(v.s);steps(n,c);const key=[n.tick,n.player.x,n.player.y,JSON.stringify(n.latched),JSON.stringify(n.charge)].join('|');if(seen.has(key))continue;seen.add(key);queue.push({s:n,route:v.route+c});}}throw Error('Маршрут последнего цикла не найден');}
for(let i=0;i<D.levels.length;i++)check('Победа: '+D.levels[i].title,()=>{const l=D.levels[i],route=solve(l,i);let s=E.createState(l);for(const rec of recordings[i]){steps(s,rec);E.commitEcho(s)}steps(s,route);assert.equal(s.status,'won');routes.push({id:l.id,title:l.title,recordings:recordings[i],final:route,cycles:s.cycles,ticks:s.ticksTotal});});
const report={method:'Node.js, actual engine from WebSim v8; fixed echo paths, breadth-first search of final cycle; replay of found routes',results,routes,passed:results.filter(x=>x.passed).length,failed:results.filter(x=>!x.passed).length};fs.writeFileSync(path.join(__dirname,'../submission/engine-verification.json'),JSON.stringify(report,null,2)+'\n');if(report.failed)process.exitCode=1;
