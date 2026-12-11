
/* «Эхо смены: Нулевая вахта». Interface, local progress and procedural art. */
(function () {
  'use strict';
  const E = window.EchoShiftEngine;
  const data = window.EchoShiftLevels;
  if (!E || !data || !Array.isArray(data.levels)) {
    document.body.innerHTML = '<main style="padding:40px;color:white;font:18px Arial"><h1>Не удалось загрузить игру</h1><p>Откройте готовый автономный index.html из корня комплекта. В нём уже собраны все части игры.</p></main>';
    return;
  }
  const levels = data.levels;
  const $ = id => document.getElementById(id);
  const esc = text => String(text == null ? '' : text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pad = n => String(n).padStart(2, '0');
  const STORE_KEY = 'echo-shift.zero-watch.v1';
  const echoColors = ['#70e1cc', '#e7ce75', '#b7b9ef'];
  const defaults = () => ({version:1,current:0,completed:[],logs:[],seenChapters:[],sound:false,trails:true});
  const systemMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let storageAvailable = true;
  function readProgress() {
    let serialized;
    try { serialized = localStorage.getItem(STORE_KEY); }
    catch (error) { storageAvailable = false; return defaults(); }
    try {
      const saved = JSON.parse(serialized || 'null');
      if (!saved || saved.version !== 1) return defaults();
      const p = defaults();
      p.current = Number.isInteger(saved.current) ? Math.min(levels.length - 1, Math.max(0, saved.current)) : 0;
      p.completed = Array.isArray(saved.completed) ? [...new Set(saved.completed.filter(id => levels.some(l => l.id === id)))] : [];
      p.logs = Array.isArray(saved.logs) ? [...new Set(saved.logs.filter(id => typeof id === 'string'))] : [];
      p.seenChapters = Array.isArray(saved.seenChapters) ? saved.seenChapters.filter(n => Number.isInteger(n) && n > 0 && n <= 5) : [];
      p.sound = saved.sound === true;
      p.trails = saved.trails !== false;
      if (typeof saved.reducedMotion === 'boolean') p.reducedMotion = saved.reducedMotion;
      return p;
    } catch (error) { return defaults(); }
  }
  let progress = readProgress();
  function reduceMotion() {
    return progress.reducedMotion ?? systemMotion.matches;
  }
  function syncPauseMotion() {
    const control = $('pauseMotion');
    if (!control) return;
    const enabled = reduceMotion();
    control.setAttribute('aria-checked', String(enabled));
    $('pauseMotionState').textContent = enabled ? 'Включено' : 'Выключено';
  }
  let mode = 'menu', state = null, levelIndex = progress.current;
  let modalKind = '', modalCloseCallback = null, previousFocus = null;
  let keys = [], touchDir = null, pendingDir = null, clockAccumulator = 0, lastRAF = 0;
  let frameRequest;
  let previousPositions = null, lastStepAt = 0, toastUntil = 0, hintVisible = false;
  let lastTapeSignature = '', lastLogSignature = '', wonShown = false, saveNoticeShown = false;
  let audioContext = null, audioMaster = null, musicDue = 0, musicStep = 0;
  const canvas = $('board'), ctx = canvas.getContext('2d');
  const heroCanvas = $('heroCanvas'), heroCtx = heroCanvas.getContext('2d');
  const directionCodes = {ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right'};

  function saveProgress() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(progress)); }
    catch (error) {
      storageAvailable = false;
      if (!saveNoticeShown) { toast('Хранилище недоступно. Прогресс останется в этой вкладке.'); saveNoticeShown = true; }
    }
  }
  function clearInput() { keys = []; touchDir = null; pendingDir = null; clockAccumulator = 0; }
  function toast(message, duration = 3600) {
    $('toast').textContent = message; $('toast').hidden = false;
    toastUntil = performance.now() + duration;
  }
  function ensureAudio() {
    if (!progress.sound) return;
    try {
      if (!audioContext) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error('Audio unavailable');
        audioContext = new AC(); audioMaster = audioContext.createGain();
        audioMaster.gain.value = 0.13; audioMaster.connect(audioContext.destination);
      }
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    } catch (error) { progress.sound = false; updateSound(); toast('Звук недоступен в этом браузере. Игра продолжится без него.'); }
  }
  function note(frequency, duration = 0.15, volume = 0.22, delay = 0, type = 'sine') {
    if (!progress.sound || !audioContext || audioContext.state !== 'running') return;
    const time = audioContext.currentTime + delay;
    const osc = audioContext.createOscillator(), gain = audioContext.createGain();
    osc.type = type; osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, time); gain.gain.exponentialRampToValueAtTime(volume, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain); gain.connect(audioMaster); osc.start(time); osc.stop(time + duration + 0.02);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  }
  function chime(kind) {
    if (kind === 'win') [261.63,329.63,392,523.25].forEach((f,i) => note(f,.8,.24,i*.13));
    else if (kind === 'echo') { note(330,.22,.2); note(495,.36,.15,.13); }
    else if (kind === 'log') { note(660,.18,.12); note(880,.3,.1,.1); }
    else note(150,.14,.12);
  }
  function updateSound() {
    $('soundButton').setAttribute('aria-pressed', String(progress.sound));
    $('soundButton').querySelector('span').textContent = progress.sound ? 'Вкл.' : 'Выкл.';
    $('soundButton').title = progress.sound ? 'Выключить звуковое сопровождение' : 'Включить звуковое сопровождение';
    if (audioMaster && audioContext) audioMaster.gain.setTargetAtTime(progress.sound ? .13 : 0, audioContext.currentTime, .06);
  }

  function openModal(title, html, actions = [], options = {}) {
    if ($('overlay').hidden) previousFocus = document.activeElement;
    modalKind = options.kind || 'info'; modalCloseCallback = options.onClose || null;
    $('modalTitle').textContent = title; $('modalBody').innerHTML = html;
    $('modalTag').textContent = options.tag || 'СЛУЖЕБНЫЙ КАНАЛ';
    $('modal').classList.toggle('wide', Boolean(options.wide));
    $('modalActions').innerHTML = '';
    for (const action of actions) {
      const button = document.createElement('button');
      button.className = 'button ' + (action.secondary ? 'secondary' : 'primary');
      button.textContent = action.text; button.addEventListener('click', action.action);
      $('modalActions').append(button);
    }
    $('overlay').hidden = false; clearInput();
    const focus = $('modalActions').querySelector('button') || $('modalClose'); focus.focus();
  }
  function closeModal(runCallback = true) {
    const resuming = modalKind === 'pause';
    const callback = modalCloseCallback; modalCloseCallback = null;
    $('overlay').hidden = true; modalKind = ''; clearInput();
    if (runCallback && callback) callback();
    if (mode === 'play') canvas.focus({preventScroll:true});
    else if (previousFocus && previousFocus.isConnected) previousFocus.focus({preventScroll:true});
    if (resuming) {
      cancelAnimationFrame(frameRequest);
      lastRAF = performance.now();
      frameRequest = requestAnimationFrame(frame);
    }
  }
  function showSettings() {
    openModal('Настройки', `<fieldset class="motion-options">
      <legend>Меньше движения</legend>
      <label><input type="radio" name="motion" value="system">Как в системе</label>
      <label><input type="radio" name="motion" value="on">Включено</label>
      <label><input type="radio" name="motion" value="off">Выключено</label>
    </fieldset>`, [{text:'Готово', action:() => closeModal()}], {kind:'settings', tag:'ДОСТУПНОСТЬ'});
    const options = $('modalBody').querySelector('.motion-options');
    const value = progress.reducedMotion === undefined ? 'system' : progress.reducedMotion ? 'on' : 'off';
    const selected = options.querySelector('input[value="'+value+'"]');
    selected.checked = true;
    selected.focus();
    options.addEventListener('change', event => {
      if (event.target.value === 'system') delete progress.reducedMotion;
      else progress.reducedMotion = event.target.value === 'on';
      saveProgress();
    });
  }
  function textParagraphs(value) {
    if (Array.isArray(value)) return value.map(item => typeof item === 'object' ? '<div class="dialog-speaker">'+esc(item.speaker || 'СМОТРИТЕЛЬ')+'</div><p>'+esc(item.text)+'</p>' : '<p>'+esc(item)+'</p>').join('');
    return '<p>'+esc(value || '')+'</p>';
  }
  function chapterFor(index) { return (data.chapters || []).find(c => Number(c.id) === levels[index].sector) || {title:['Пробуждение','Синхронизация','Перегрузка','Цепная реакция','Последний цикл'][levels[index].sector - 1]}; }
  function chapterIntro() {
    const chapter = chapterFor(levelIndex), sector = levels[levelIndex].sector;
    if (progress.seenChapters.includes(sector)) return;
    const intro = chapter.intro || [{speaker:'Смотритель',text:levels[levelIndex].brief}];
    const prologue = sector === 1 && data.story && data.story.prologue ? textParagraphs(data.story.prologue) : '';
    const begin = () => { progress.seenChapters.push(sector); saveProgress(); closeModal(false); };
    openModal(chapter.title, '<div class="dialog-number">0'+sector+'</div>'+prologue+textParagraphs(intro), [{text:sector === 1 ? 'Принять вахту →' : 'Открыть отсек →',action:begin}], {kind:'chapter',tag:'ВХОДЯЩАЯ ПЕРЕДАЧА / ОТСЕК 0'+sector,onClose:() => { progress.seenChapters.push(sector); saveProgress(); }});
  }
  function updateMenu() {
    const hasProgress = progress.completed.length > 0 || state !== null;
    $('continueButton').innerHTML = (hasProgress ? 'Продолжить вахту' : 'Начать вахту')+' <span aria-hidden="true">↗</span>';
    $('savedNote').textContent = hasProgress ? 'Восстановлено задач: '+progress.completed.length+' из '+levels.length+'. Прогресс сохраняется между задачами.' : 'Короткое обучение — прямо в первом отсеке.';
    if (!storageAvailable) $('savedNote').textContent = 'Хранилище браузера недоступно. Прогресс сохранится только в этой вкладке.';
    $('logCount').textContent = pad(progress.logs.length);
  }
  function showMenu() {
    closeModal(false); mode = 'menu'; clearInput();
    $('menuScreen').hidden = false; $('gameScreen').hidden = true;
    $('footerMessage').textContent = 'АРХИВ ВАХТЫ / НИ ОДИН МАРШРУТ НЕ ПРОПАДАЕТ ЗРЯ';
    updateMenu(); window.scrollTo(0,0);
  }
  function startLevel(index, keepState = false) {
    index = Math.max(0, Math.min(levels.length - 1, index));
    closeModal(false);
    if (!keepState || !state || index !== levelIndex || state.status === 'won') state = E.createState(levels[index]);
    levelIndex = index; progress.current = index; mode = 'play'; wonShown = false;
    clearInput(); hintVisible = false; $('hintBox').hidden = true; $('hintButton').innerHTML = 'Показать подсказку <span>?</span>';
    lastTapeSignature = ''; previousPositions = null; lastStepAt = performance.now();
    const level = levels[index], chapter = chapterFor(index);
    $('sectorLabel').textContent = 'ОТСЕК '+pad(level.sector)+' / '+chapter.title.toUpperCase();
    $('levelTitle').textContent = level.title;
    $('levelSubtitle').textContent = level.subtitle || (level.lesson && level.lesson.title) || '';
    $('missionBrief').textContent = level.brief;
    $('roomCounter').textContent = 'ЗАДАЧА '+pad(index+1)+' / '+pad(levels.length);
    $('boardTip').textContent = index === 0 ? 'Плита → Space → новый маршрут к двери' : (level.lesson && level.lesson.text) || 'Space — оставить копию. Z — повторить текущую смену.';
    $('footerMessage').textContent = 'АВТОСОХРАНЕНИЕ МЕЖДУ ЗАДАЧАМИ / ПЕРЕЗАГРУЗКА НАЧИНАЕТ ТЕКУЩУЮ ЗАДАЧУ ЗАНОВО';
    $('menuScreen').hidden = true; $('gameScreen').hidden = false;
    saveProgress(); updateHUD(); updateMenu(); canvas.focus({preventScroll:true});
    ensureAudio(); chapterIntro(); window.scrollTo(0,0);
  }
  function selectable(index) { return index === 0 || progress.completed.includes(levels[index].id) || progress.completed.includes(levels[index-1].id) || index === progress.current; }
  function showMap() {
    let html = '<p>Каждый отсек содержит две отдельные задачи. Пройденные задачи можно повторить.</p><div class="level-grid">';
    for (let sector=1;sector<=5;sector++) {
      const entries = levels.map((level,index) => ({level,index})).filter(x => x.level.sector === sector);
      const chapter = entries.length ? chapterFor(entries[0].index) : {title:''};
      html += '<section class="chapter-card"><h3><span>'+pad(sector)+'</span>'+esc(chapter.title)+'</h3>';
      entries.forEach(({level,index}) => { html += '<button class="room-choice" data-level="'+index+'" '+(selectable(index) ? '' : 'disabled')+'><span>'+pad(index+1)+' · '+esc(level.title)+'</span><span class="room-badge">'+(progress.completed.includes(level.id)?'✓':selectable(index)?'→':'ЗАКРЫТО')+'</span></button>'; });
      html += '</section>';
    }
    html += '</div>';
    openModal('Карта станции',html,[{text:'Вернуться',secondary:true,action:() => closeModal()}],{kind:'map',wide:true,tag:'КОНТУРЫ / '+progress.completed.length+' ИЗ '+levels.length+' ВОССТАНОВЛЕНО'});
    $('modalBody').querySelectorAll('[data-level]').forEach(button => button.addEventListener('click',() => startLevel(Number(button.dataset.level))));
  }
  function showHelp() {
    openModal('Как работает эхо', '<p>У тебя есть двенадцать секунд на маршрут. Затем робот возвращается на старт, а прошлая смена становится временной копией.</p><div class="help-callout">Нажми <b>Space</b> раньше, чтобы закончить запись. Эхо повторит путь и останется в последней точке до конца цикла.</div><div class="key-grid"><kbd>W A S D / ↑ ← ↓ →</kbd><span>Движение по клеткам</span><kbd>Space</kbd><span>Закрепить маршрут как новое эхо</span><kbd>Z</kbd><span>Начать текущий цикл заново, без записи</span><kbd>X</kbd><span>Удалить последнее эхо и начать цикл заново</span><kbd>R</kbd><span>Сбросить текущую задачу</span><kbd>Esc</kbd><span>Пауза</span></div><p><b>Электричество:</b> робот и эха проводят ток. Связь появляется по прямой горизонтали или вертикали, на расстоянии до трёх клеток. Стены перекрывают связь. Копии могут стоять на плитах и открывать двери.</p><p><b>Накопители</b> удерживают заряд после включения. <b>Изолирующий пол</b> позволяет ходить, но стоящий на нём робот не проводит ток. Источники с пунктирным кольцом включаются импульсами.</p><p>Одновременно можно сохранить три эха. После этого таймер только повторяет цикл. Чтобы записать другой маршрут, удали последнее эхо кнопкой X. Эхо воспроизводит запись даже при повторном закрытии двери.</p><p class="credits">Открытые задачи и записи журнала сохраняются между запусками. Незаконченная задача после перезагрузки начинается заново.</p>',[{text:'Понятно →',action:() => closeModal()}],{kind:'help',tag:'ПАМЯТКА ОПЕРАТОРА'});
  }
  function showJournal() {
    const entries = levels.flatMap(level => (level.logs||[]).map(log => ({...log,room:level.title})));
    const found = entries.filter(log => progress.logs.includes(log.id));
    const html = '<p>Записки появляются в журнале, когда АР-7 проходит по значку документа на карте.</p>'+(found.length ? found.map(log => '<article class="journal-entry"><h3>'+esc(log.title || log.room)+'</h3><p>'+esc(log.text)+'</p></article>').join('') : '<div class="help-callout">Журнал пока пуст. Первый фрагмент памяти ждёт в отсеке «Пробуждение».</div>');
    openModal('Журнал станции',html,[{text:'Закрыть журнал',secondary:true,action:() => closeModal()}],{kind:'journal',tag:'ВОССТАНОВЛЕНО ЗАПИСЕЙ / '+pad(found.length)});
  }
  function showPause() {
    if (mode !== 'play' || !state || state.status !== 'playing') return;
    openModal('Вахта подождёт.', '<p>'+esc(levels[levelIndex].title)+'. Время остановлено; текущие эха и заряд сохранены в этой вкладке.</p><p>Вернись к задаче или выбери другой отсек. Перезагрузка страницы начнёт текущую задачу заново.</p>' +
      '<button type="button" class="pause-motion" id="pauseMotion" role="switch" aria-labelledby="pauseMotionLabel"><span id="pauseMotionLabel">Меньше движения</span><span id="pauseMotionState" aria-hidden="true"></span></button>',[
      {text:'Продолжить →',action:() => closeModal()},
      {text:'Карта станции',secondary:true,action:showMap},
      {text:'Главное меню',secondary:true,action:showMenu}
    ],{kind:'pause',tag:'ПАУЗА / ЦИКЛ '+pad(state.cycles)});
    syncPauseMotion();
    $('pauseMotion').addEventListener('click', () => {
      progress.reducedMotion = !reduceMotion();
      syncPauseMotion();
      saveProgress();
    });
  }
  function confirmReset() {
    if (!state || mode !== 'play') return;
    openModal('Начать эту задачу заново?', '<p>Эха и заряд накопителей в этой задаче будут очищены. Пройденные задачи и найденные записи останутся.</p>',[
      {text:'Начать заново',action:() => { state = E.resetState(levels[levelIndex]); previousPositions = null; lastTapeSignature = ''; wonShown = false; closeModal(false); updateHUD(); toast('Задача начата заново.'); }},
      {text:'Оставить как есть',secondary:true,action:() => closeModal()}
    ],{kind:'reset',tag:'ПЕРЕЗАПУСК ЗАДАЧИ'});
  }
  function showWin() {
    if (wonShown) return; wonShown = true; clearInput(); chime('win');
    if (!progress.completed.includes(state.level.id)) progress.completed.push(state.level.id);
    progress.current = Math.min(levels.length-1, levelIndex+1); saveProgress(); updateHUD();
    const final = levelIndex === levels.length-1;
    const stats = '<div class="win-stats"><div><strong>'+state.echoes.length+'</strong><small>ЭХА В КОНТУРЕ</small></div><div><strong>'+state.cycles+'</strong><small>ЦИКЛОВ</small></div><div><strong>'+progress.completed.length+'/'+levels.length+'</strong><small>ЗАДАЧ ГОТОВО</small></div></div>';
    const body = final ? textParagraphs(data.story && data.story.ending || 'Контур восстановлен. Впервые за долгое время часы станции показывают тринадцатую секунду. Вахта окончена.') : '<p>'+esc(levels[levelIndex].completeText || 'Контур отвечает. Твоя запись осталась в памяти станции — теперь можно идти дальше.')+'</p>';
    const outro = !final && levelIndex % 2 === 1 && chapterFor(levelIndex).outro ? textParagraphs(chapterFor(levelIndex).outro) : '';
    const actions = final ? [{text:'Карта станции',action:showMap},{text:'Главное меню',secondary:true,action:showMenu}] : [{text:'Следующая задача →',action:() => startLevel(levelIndex+1)},{text:'Повторить',secondary:true,action:() => startLevel(levelIndex)}];
    openModal(final ? 'Наступила тринадцатая секунда.' : 'Контур восстановлен.',body+outro+stats,actions,{kind:'win',tag:final?'СМЕНА ЗАВЕРШЕНА':'ЗАДАЧА '+pad(levelIndex+1)+' / ГОТОВО'});
  }
  function processEvents() {
    for (const event of state.events || []) {
      if (event.type === 'echo-created') { toast('Эхо '+pad(state.echoes.length)+' закреплено. Теперь запиши следующий маршрут.',2600); chime('echo'); }
      else if (event.type === 'echo-limit') toast('В памяти три эха. Нажми X, чтобы убрать последнее.');
      else if (event.type === 'echo-removed') toast('Последнее эхо удалено. Цикл начат заново.',2400);
      else if (event.type === 'echo-empty') toast('Пока нет сохранённых эхо.');
      else if (event.type === 'receiver-latched') { const receiver=state.level.receivers.find(r=>r.id===event.id); toast('Накопитель «'+(receiver && receiver.label || 'реле')+'» заряжен. Он останется включённым.',2600); chime('log'); }
      else if (event.type === 'log-found' && !progress.logs.includes(event.id)) { progress.logs.push(event.id); saveProgress(); $('logCount').textContent=pad(progress.logs.length); toast('Найдена запись: '+(event.title || 'журнал станции')+'. Открой «Журнал».',3500); chime('log'); }
      else if (event.type === 'cycle-restarted') { previousPositions = null; if (event.reason === 'auto-limit') toast('Цикл повторяется. Три эха остаются в памяти.',2000); }
    }
    if (state.status === 'won') showWin();
  }
  function command(name) {
    if (mode !== 'play' || !state || state.status !== 'playing' || !$('overlay').hidden) return;
    clearInput(); E[name](state); previousPositions=null; lastStepAt=performance.now();
    processEvents(); updateHUD(); canvas.focus({preventScroll:true});
  }
  function updateHUD() {
    if (!state) return;
    const level = state.level, ratio = Math.min(1,state.tick/60);
    $('clock').innerHTML = Math.max(0,12-state.tick*.2).toFixed(1)+'<span>с</span>';
    $('recordFill').style.width=(ratio*100)+'%'; $('echoTracks').style.setProperty('--tick',(ratio*100)+'%');
    $('cycleNumber').textContent='ЦИКЛ '+pad(state.cycles);
    $('playStatus').textContent=state.status==='won'?'КОНТУР ВОССТАНОВЛЕН':'ЛИНИЯ АКТИВНА';
    $('commitButton').disabled=state.echoes.length>=3 || state.status!=='playing';
    $('undoButton').disabled=!state.echoes.length || state.status!=='playing';
    $('restartButton').disabled=state.status!=='playing';
    $('trailsButton').textContent='Маршруты: '+(progress.trails?'вкл.':'выкл.'); $('trailsButton').setAttribute('aria-pressed',String(progress.trails));
    const plates = level.plates.map(p => ({label:'Плита '+(p.label||p.id),active:state.plates[p.id]}));
    const receivers = level.receivers.map(r => ({label:(r.latch?'Накопитель ':'Приёмник ')+(r.label||r.id),active:state.receiverPowered[r.id],extra:r.latch&&!state.latched[r.id]?Math.round(100*(state.charge[r.id]||0)/r.chargeTicks)+'%':''}));
    $('objectiveList').innerHTML=plates.concat(receivers).map(o=>'<div class="objective '+(o.active?'active':'')+'"><span class="condition-icon">'+(o.active?'✓':'')+'</span><span>'+esc(o.label)+'</span><small>'+esc(o.extra||'')+'</small></div>').join('');
    if (!plates.length&&!receivers.length) $('objectiveList').innerHTML='<div class="objective"><span class="condition-icon">→</span>Достигни выхода</div>';
    $('completedCounter').textContent=progress.completed.length+' ВОССТАНОВЛЕНО';
    $('progressDots').innerHTML=levels.map((l,i)=>'<i class="'+(progress.completed.includes(l.id)?'done ':'')+(i===levelIndex?'current':'')+'"></i>').join('');
    const tapeSignature=state.echoes.map(e=>e.id+':'+e.frames.map(p=>p.x+','+p.y).join(';')).join('|');
    if (tapeSignature!==lastTapeSignature || !$('echoTracks').children.length) {
      lastTapeSignature=tapeSignature;
      $('echoTracks').innerHTML=[0,1,2].map(i=>{
        const e=state.echoes[i]; let bars=''; let movement=0;
        for(let t=1;t<=60;t++){const moving=e&&e.frames[t]&&(e.frames[t].x!==e.frames[t-1].x||e.frames[t].y!==e.frames[t-1].y);if(moving)movement++;bars+='<i class="'+(moving?'moving':'')+'"></i>';}
        return '<div class="echo-slot '+(e?'filled':'')+'" style="--echo-color:'+echoColors[i]+'"><div class="echo-caption"><span>ЭХО '+pad(i+1)+'</span><span>'+(e?movement+' ШАГОВ':'ПУСТО')+'</span></div><div class="tape">'+bars+(e?'<span class="playhead"></span>':'')+'</div></div>';
      }).join('');
    }
  }

  function roundRect(c,x,y,w,h,r,fill,stroke,line=1) {
    r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();
    if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.lineWidth=line;c.strokeStyle=stroke;c.stroke();}
  }
  function line(c,x1,y1,x2,y2,color,width=1) {c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.strokeStyle=color;c.lineWidth=width;c.stroke();}
  function circle(c,x,y,r,fill,stroke,width=1) {c.beginPath();c.arc(x,y,r,0,Math.PI*2);if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}}
  function sizeCanvas(element,context) {
    const rect=element.getBoundingClientRect();const w=Math.max(1,rect.width),h=Math.max(1,rect.height),dpr=Math.min(window.devicePixelRatio||1,2);
    const bw=Math.round(w*dpr),bh=Math.round(h*dpr);
    if(element.width!==bw||element.height!==bh){element.width=bw;element.height=bh;}
    context.setTransform(dpr,0,0,dpr,0,0);context.clearRect(0,0,w,h);return{w,h};
  }
  function drawRobot(c,x,y,size,color,ghost=false,label='7') {
    c.save();c.translate(x,y);const s=size;
    c.fillStyle='#00000039';c.beginPath();c.ellipse(0,s*.23,s*.32,s*.11,0,0,Math.PI*2);c.fill();
    line(c,-s*.16,s*.12,-s*.18,s*.32,ghost?color:'#7a8fa2',s*.1);line(c,s*.16,s*.12,s*.18,s*.32,ghost?color:'#7a8fa2',s*.1);
    roundRect(c,-s*.34,-s*.24,s*.12,s*.34,s*.04,ghost?color+'44':'#7e94a5',ghost?color:null,s*.025);
    roundRect(c,s*.22,-s*.24,s*.12,s*.34,s*.04,ghost?color+'44':'#7e94a5',ghost?color:null,s*.025);
    roundRect(c,-s*.26,-s*.39,s*.52,s*.63,s*.1,ghost?'#163139':'#eaf0ef',color,s*.035);
    roundRect(c,-s*.21,-s*.29,s*.42,s*.2,s*.045,'#132431',ghost?color:null,s*.015);
    line(c,-s*.11,-s*.19,s*.1,-s*.19,ghost?color:'#ff875d',s*.038);
    roundRect(c,-s*.2,s*.08,s*.4,s*.07,s*.018,ghost?color:'#ff875d');
    c.fillStyle=ghost?color:'#304758';c.textAlign='center';c.textBaseline='middle';c.font='bold '+Math.max(7,s*.17)+'px Arial';c.fillText(label,0,s*.005);
    if(ghost){c.globalAlpha=.7;circle(c,0,0,s*.45,null,color+'77',s*.02);}
    c.restore();
  }
  function drawBoard(now) {
    if (!state || mode!=='play' || !ctx) return;
    const {w,h}=sizeCanvas(canvas,ctx),level=state.level;
    const rows=level.rows.length,cols=level.rows[0].length;
    const cell=Math.min((w-26)/cols,(h-36)/rows), ox=(w-cols*cell)/2, oy=(h-rows*cell)/2-5;
    if (cell <= 5) return;
    ctx.save();ctx.translate(ox,oy);
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const px=x*cell,py=y*cell;
      if(level.rows[y][x]==='#'){
        roundRect(ctx,px+1,py+4,cell-2,cell-2,cell*.07,'#07111d');
        roundRect(ctx,px+1,py+1,cell-2,cell-5,cell*.06,'#263b4d','#3c5264',.6);
        line(ctx,px+cell*.17,py+cell*.23,px+cell*.8,py+cell*.23,'#587084',.6);
      }else{
        roundRect(ctx,px+1,py+1,cell-2,cell-2,cell*.035,(x+y)%2?'#172839':'#182b3c');
        ctx.fillStyle='#345065';ctx.fillRect(px+cell*.5-1,py+cell*.5-1,1.3,1.3);
      }
    }
    for(const ins of level.insulators){
      const x=ins.x*cell,y=ins.y*cell;ctx.save();ctx.beginPath();ctx.rect(x+2,y+2,cell-4,cell-4);ctx.clip();ctx.fillStyle='#46383c';ctx.fillRect(x,y,cell,cell);
      for(let d=-cell;d<cell*2;d+=cell*.22)line(ctx,x+d,y,x+d+cell,y+cell,'#90654d',cell*.035);ctx.restore();
    }
    if(progress.trails && !reduceMotion()){
      for(let i=0;i<state.echoes.length;i++){
        const e=state.echoes[i];ctx.save();ctx.globalAlpha=.24;ctx.strokeStyle=echoColors[i%3];ctx.lineWidth=cell*.07;ctx.setLineDash([cell*.09,cell*.13]);ctx.beginPath();
        e.frames.forEach((p,j)=>j?ctx.lineTo((p.x+.5)*cell,(p.y+.5)*cell):ctx.moveTo((p.x+.5)*cell,(p.y+.5)*cell));ctx.stroke();ctx.restore();
      }
    }
    if(progress.trails){
      for(const relay of level.relays){const x=(relay.x+.5)*cell,y=(relay.y+.5)*cell;ctx.save();ctx.setLineDash([cell*.08,cell*.08]);roundRect(ctx,x-cell*.28,y-cell*.28,cell*.56,cell*.56,cell*.04,null,'#80949b',cell*.025);ctx.restore();}
    }
    for(const link of state.links||[]){
      const a=link.from,b=link.to;ctx.save();
      if(link.powered){ctx.shadowColor='#70e1cc';ctx.shadowBlur=cell*.18;line(ctx,(a.x+.5)*cell,(a.y+.5)*cell,(b.x+.5)*cell,(b.y+.5)*cell,'#70e1cc',cell*.07);ctx.shadowBlur=0;line(ctx,(a.x+.5)*cell,(a.y+.5)*cell,(b.x+.5)*cell,(b.y+.5)*cell,'#dcfff1',cell*.021);}
      else if(progress.trails){ctx.setLineDash([cell*.06,cell*.1]);line(ctx,(a.x+.5)*cell,(a.y+.5)*cell,(b.x+.5)*cell,(b.y+.5)*cell,'#607887',cell*.025);}
      ctx.restore();
    }
    const goal=level.goal;
    const exitReady=goal.receivers.every(id=>state.receiverPowered[id])&&goal.plates.every(id=>state.plates[id]);
    const ex=(level.exit.x+.5)*cell,ey=(level.exit.y+.5)*cell;
    roundRect(ctx,ex-cell*.39,ey-cell*.39,cell*.78,cell*.78,cell*.08,exitReady?'#ff875d22':'#293747',exitReady?'#ff875d':'#7591a1',cell*.035);
    ctx.save();ctx.strokeStyle=exitReady?'#ffba98':'#9ab1bf';ctx.lineWidth=cell*.055;ctx.beginPath();ctx.moveTo(ex-cell*.14,ey-cell*.17);ctx.lineTo(ex+cell*.09,ey);ctx.lineTo(ex-cell*.14,ey+cell*.17);ctx.stroke();ctx.restore();
    for(const p of level.plates){const x=(p.x+.5)*cell,y=(p.y+.5)*cell,active=state.plates[p.id];roundRect(ctx,x-cell*.32,y-cell*.32,cell*.64,cell*.64,cell*.09,active?'#e7ce75':'#403e2b','#e7ce75',cell*.028);ctx.fillStyle=active?'#22333e':'#f0d98a';ctx.font='bold '+cell*.23+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(p.label||p.id).slice(-2),x,y);}
    for(const source of level.sources){const x=(source.x+.5)*cell,y=(source.y+.5)*cell;const active=!source.pulse||((state.tick+(source.pulse.offset||0))%source.pulse.period)<source.pulse.on;ctx.save();if(source.pulse)ctx.setLineDash([cell*.08,cell*.07]);circle(ctx,x,y,cell*.36,active?'#ff875d25':'#243443',active?'#ff875d':'#647988',cell*.035);ctx.restore();circle(ctx,x,y,cell*.23,active?'#ff875d':'#596c7a');ctx.beginPath();ctx.moveTo(x+cell*.045,y-cell*.17);ctx.lineTo(x-cell*.1,y+cell*.01);ctx.lineTo(x+cell*.015,y+cell*.01);ctx.lineTo(x-cell*.04,y+cell*.17);ctx.lineTo(x+cell*.12,y-cell*.045);ctx.lineTo(x,y-cell*.045);ctx.fillStyle='#172432';ctx.fill();}
    for(const r of level.receivers){const x=(r.x+.5)*cell,y=(r.y+.5)*cell,active=state.receiverPowered[r.id];roundRect(ctx,x-cell*.32,y-cell*.32,cell*.64,cell*.64,cell*.05,active?'#70e1cc25':'#18313c',active?'#70e1cc':'#6b9299',cell*.035);circle(ctx,x,y,cell*.14,active?'#70e1cc':null,active?null:'#6b9299',cell*.035);if(r.latch){ctx.save();ctx.strokeStyle='#e7ce75';ctx.lineWidth=cell*.055;ctx.beginPath();ctx.arc(x,y,cell*.39,-Math.PI/2,-Math.PI/2+Math.PI*2*Math.min(1,(state.charge[r.id]||0)/r.chargeTicks));ctx.stroke();ctx.restore();}ctx.fillStyle=active?'#ddfff3':'#8ba8ae';ctx.textAlign='center';ctx.font=cell*.17+'px Arial';ctx.fillText(String(r.label||r.id).slice(-3),x,y+cell*.49);}
    for(const door of level.doors){const x=door.x*cell,y=door.y*cell,open=state.doorOpen[door.id];if(open){line(ctx,x+cell*.07,y+cell*.15,x+cell*.07,y+cell*.85,'#70e1cc',cell*.05);line(ctx,x+cell*.93,y+cell*.15,x+cell*.93,y+cell*.85,'#70e1cc',cell*.05);}else{roundRect(ctx,x+2,y+2,cell-4,cell-4,cell*.035,'#425469','#9bb0bd',cell*.03);for(let n=.22;n<.9;n+=.22)line(ctx,x+cell*.17,y+cell*n,x+cell*.83,y+cell*n,'#142d3c',cell*.06);circle(ctx,x+cell*.5,y+cell*.5,cell*.08,'#ff875d');}}
    for(const log of level.logs){if(progress.logs.includes(log.id))continue;const x=(log.x+.5)*cell,y=(log.y+.5)*cell;roundRect(ctx,x-cell*.16,y-cell*.22,cell*.32,cell*.42,cell*.03,'#e1e9ed');for(let n=-.1;n<=.1;n+=.1)line(ctx,x-cell*.09,y+cell*n,x+cell*.09,y+cell*n,'#335064',cell*.025);}
    const mix=Math.min(1,Math.max(0,(now-lastStepAt)/145));
    function interp(p,old){return old?{x:old.x+(p.x-old.x)*mix,y:old.y+(p.y-old.y)*mix}:p;}
    state.ghostPositions.forEach((ghost,i)=>{const prev=previousPositions&&previousPositions.ghosts.find(g=>g.id===ghost.id),p=interp(ghost,prev);drawRobot(ctx,(p.x+.5)*cell,(p.y+.5)*cell,cell*.85,echoColors[i%3],true,String(i+1));});
    const player=interp(state.player,previousPositions&&previousPositions.player);drawRobot(ctx,(player.x+.5)*cell,(player.y+.5)*cell,cell*.9,'#ff875d',false);
    ctx.restore();
  }
  function drawHero(now) {
    if(mode!=='menu'||!heroCtx)return;
    const {w,h}=sizeCanvas(heroCanvas,heroCtx),c=heroCtx;
    const unit=Math.min((w-32)/8,(h-20)/7),ox=(w-unit*8)/2,oy=(h-unit*7)/2;
    if (unit <= 4) return;
    c.save();c.translate(ox,oy);
    for(let y=0;y<6;y++)for(let x=0;x<8;x++){const wall=(y===0||y===5)&&(x<3||x>5)||((x===0||x===7)&&y>1&&y<4);roundRect(c,x*unit+2,y*unit+2,unit-4,unit-4,4,wall?'#2a4457':'#162b3b',wall?'#4e687a':'#294354',.6);if(!wall){circle(c,(x+.5)*unit,(y+.5)*unit,1,'#47677a');}}
    const points=[{x:1.5,y:2.5},{x:3.5,y:2.5},{x:5.5,y:2.5},{x:5.5,y:4.5}];
    c.save();c.strokeStyle='#70e1cc';c.lineWidth=3;c.shadowBlur=13;c.shadowColor='#70e1cc';c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x*unit,p.y*unit):c.moveTo(p.x*unit,p.y*unit));c.stroke();c.restore();
    if (!reduceMotion()) {
      for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1],t=(now/2200+i*.2)%1;circle(c,(a.x+(b.x-a.x)*t)*unit,(a.y+(b.y-a.y)*t)*unit,3,'#e6fff6');}
    }
    circle(c,points[0].x*unit,points[0].y*unit,unit*.26,'#ff875d');c.fillStyle='#182a36';c.font='bold '+unit*.28+'px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText('+',points[0].x*unit,points[0].y*unit);
    drawRobot(c,3.5*unit,2.5*unit,unit*.9,'#70e1cc',true,'1');drawRobot(c,5.5*unit,2.5*unit,unit*.9,'#e7ce75',true,'2');drawRobot(c,5.5*unit,4.5*unit,unit*1.05,'#ff875d');
    c.fillStyle='#8cabbc';c.font=unit*.16+'px Consolas, monospace';c.textAlign='left';c.fillText('ПАМЯТЬ / 12 СЕКУНД',unit*.4,unit*6.4);c.textAlign='right';c.fillStyle='#ffab88';c.fillText('АР-7 →',unit*7.5,unit*6.4);c.restore();
  }
  function tickGame(now) {
    const beforeCycles=state.cycles;
    previousPositions={player:{...state.player},ghosts:state.ghostPositions.map(g=>({...g}))};
    const dir=touchDir||keys[keys.length-1]||pendingDir||null;pendingDir=null;
    E.tick(state,dir);lastStepAt=now;
    if(state.cycles!==beforeCycles)previousPositions=null;
    processEvents();updateHUD();
  }
  function frame(now) {
    const elapsed=lastRAF?Math.min(now-lastRAF,250):0;lastRAF=now;
    if(mode==='play'&&state&&state.status==='playing'&&$('overlay').hidden&&!document.hidden){clockAccumulator+=elapsed;while(clockAccumulator>=200&&$('overlay').hidden&&state.status==='playing'){clockAccumulator-=200;tickGame(now);}}
    else clockAccumulator=0;
    if(now>toastUntil)$('toast').hidden=true;
    if(progress.sound&&audioContext&&mode==='play'&&$('overlay').hidden&&now>musicDue){const notes=[130.81,164.81,196,146.83];note(notes[musicStep%4],3.7,.045);note(notes[musicStep%4]*2,2.9,.018,.5);musicStep++;musicDue=now+4000;}
    drawBoard(now);drawHero(now);frameRequest=requestAnimationFrame(frame);
  }

  $('continueButton').addEventListener('click',()=>startLevel(state&&state.status==='playing'?levelIndex:progress.current,Boolean(state&&state.status==='playing')));
  $('brandHome').addEventListener('click',()=>mode==='play'?showPause():showMenu());
  $('levelSelectButton').addEventListener('click',showMap);$('mapButton').addEventListener('click',showMap);
  $('helpButton').addEventListener('click',showHelp);$('journalButton').addEventListener('click',showJournal);
  $('settingsButton').addEventListener('click',showSettings);
  systemMotion.addEventListener('change', syncPauseMotion);
  $('pauseButton').addEventListener('click',showPause);$('modalClose').addEventListener('click',()=>closeModal());
  $('soundButton').addEventListener('click',()=>{progress.sound=!progress.sound;updateSound();ensureAudio();saveProgress();if(progress.sound)note(392,.25,.15);});
  $('commitButton').addEventListener('click',()=>command('commitEcho'));
  $('restartButton').addEventListener('click',()=>command('restartCycle'));
  $('undoButton').addEventListener('click',()=>command('undoEcho'));
  $('resetButton').addEventListener('click',confirmReset);
  $('trailsButton').addEventListener('click',()=>{progress.trails=!progress.trails;saveProgress();updateHUD();});
  $('hintButton').addEventListener('click',()=>{hintVisible=!hintVisible;$('hintBox').hidden=!hintVisible;$('hintBox').textContent=levels[levelIndex].hint;$('hintButton').innerHTML=(hintVisible?'Скрыть подсказку':'Показать подсказку')+' <span>?</span>';});
  $('creditsButton').addEventListener('click',()=>openModal('Эхо смены', '<p>Нулевая вахта — история ремонтного робота АР-7, который учится доверять своим прошлым попыткам.</p><div class="credit-rule"></div><p><b>Кряжев Артем Денисович</b><br>Группа Б25-517<br>Национальный исследовательский ядерный университет «МИФИ»</p><p class="credits">Учебный проект по генеративному искусственному интеллекту. Программный прототип и документация подготовлены с помощью ChatGPT. Графика и звук создаются программно, внешние ресурсы не загружаются. Версия 1.0.0.</p>',[{text:'Вернуться',secondary:true,action:()=>closeModal()}],{kind:'credits',tag:'О ПРОЕКТЕ / 2026'}));
  document.querySelectorAll('[data-dir]').forEach(button=>{
    button.addEventListener('pointerdown',event=>{event.preventDefault();touchDir=button.dataset.dir;pendingDir=touchDir;if(button.setPointerCapture)button.setPointerCapture(event.pointerId);});
    ['pointerup','pointercancel','lostpointercapture'].forEach(name=>button.addEventListener(name,()=>{touchDir=null;}));
  });
  window.addEventListener('keydown',event=>{
    if (event.code === 'Escape' && event.repeat) {
      event.preventDefault();
      return;
    }
    if(!$('overlay').hidden){
      if(event.code==='Escape'){event.preventDefault();closeModal();}
      if(event.code==='Tab'){
        const all=[...$('modal').querySelectorAll('button:not(:disabled),a[href],input')].filter(el=>!el.hidden);
        const first=all[0],last=all[all.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
      return;
    }
    if(mode!=='play'||!state)return;
    if(event.code==='Escape'){event.preventDefault();showPause();return;}
    if(state.status!=='playing')return;
    const dir=directionCodes[event.code];
    if(dir){event.preventDefault();if(!keys.includes(dir))keys.push(dir);pendingDir=dir;return;}
    if(event.repeat)return;
    if(event.code==='Space'){event.preventDefault();command('commitEcho');}
    else if(event.code==='KeyZ'){event.preventDefault();command('restartCycle');}
    else if(event.code==='KeyX'){event.preventDefault();command('undoEcho');}
    else if(event.code==='KeyR'){event.preventDefault();confirmReset();}
  });
  window.addEventListener('keyup',event=>{const dir=directionCodes[event.code];if(dir)keys=keys.filter(d=>d!==dir);});
  window.addEventListener('blur',()=>{clearInput();if(mode==='play'&&$('overlay').hidden&&state&&state.status==='playing')showPause();});
  document.addEventListener('visibilitychange',()=>{clearInput();if(document.hidden&&mode==='play'&&$('overlay').hidden)showPause();});
  updateSound();updateMenu();frameRequest=requestAnimationFrame(frame);
})();

