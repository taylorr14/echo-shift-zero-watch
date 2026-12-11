
/*
 * «Эхо смены: Нулевая вахта» — deterministic grid/circuit simulation.
 * Written for this project. No DOM, timers, storage, network or random values.
 * All commands mutate their state and return it. Rendering owns the 200 ms clock.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EchoShiftEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TICK_SECONDS = 0.2;
  const CYCLE_TICKS = 60;
  const CYCLE_SECONDS = 12;
  const MAX_ECHOES = 3;
  const LINK_RANGE = 3;
  const DIRECTIONS = Object.freeze({
    up: Object.freeze({ x: 0, y: -1 }),
    down: Object.freeze({ x: 0, y: 1 }),
    left: Object.freeze({ x: -1, y: 0 }),
    right: Object.freeze({ x: 1, y: 0 })
  });

  const point = p => ({ x: p.x, y: p.y });
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const inside = (level, p) => Number.isInteger(p.x) && Number.isInteger(p.y) &&
    p.y >= 0 && p.y < level.rows.length && p.x >= 0 && p.x < level.rows[0].length;
  const wall = (level, p) => !inside(level, p) || level.rows[p.y][p.x] === '#';
  const requires = value => ({
    receivers: (value && value.receivers || []).map(String),
    plates: (value && value.plates || []).map(String)
  });
  const copy = value => JSON.parse(JSON.stringify(value));

  function normalizeLevel(input) {
    if (!input || !Array.isArray(input.rows) || input.rows.length < 1 ||
        typeof input.rows[0] !== 'string' || input.rows[0].length < 1) {
      throw new TypeError('Уровень должен содержать непустую прямоугольную карту rows.');
    }
    const width = input.rows[0].length;
    if (input.rows.some(row => typeof row !== 'string' || row.length !== width)) {
      throw new TypeError('Все строки карты должны иметь одинаковую длину.');
    }
    const level = Object.assign({}, input, {
      rows: input.rows.slice(),
      start: point(input.start || {}),
      exit: point(input.exit || {}),
      goal: requires(input.goal && input.goal.requires || input.goal),
      sources: (input.sources || []).map(s => Object.assign({}, s, {
        id: String(s.id), pulse: s.pulse ? Object.assign({}, s.pulse) : undefined
      })),
      receivers: (input.receivers || []).map(r => Object.assign({}, r, {
        id: String(r.id),
        latch: Boolean(r.latch),
        chargeTicks: Math.max(1, Math.floor(Number(r.chargeTicks) || 1))
      })),
      plates: (input.plates || []).map(p => Object.assign({}, p, { id: String(p.id) })),
      doors: (input.doors || []).map(d => Object.assign({}, d, {
        id: String(d.id), requires: requires(d.requires)
      })),
      insulators: (input.insulators || []).map(point),
      relays: (input.relays || []).map(point),
      logs: (input.logs || []).map(l => Object.assign({}, l, { id: String(l.id) }))
    });
    const placed = [level.start, level.exit].concat(level.sources, level.receivers,
      level.plates, level.doors, level.insulators, level.relays, level.logs);
    if (placed.some(p => wall(level, p))) {
      throw new TypeError('Старт, выход и игровые объекты должны находиться на проходимых клетках.');
    }
    for (const kind of ['sources', 'receivers', 'plates', 'doors', 'logs']) {
      const ids = level[kind].map(item => item.id);
      if (new Set(ids).size !== ids.length || ids.some(id => id === 'undefined' || !id)) {
        throw new TypeError('Внутри ' + kind + ' нужны уникальные непустые id.');
      }
    }
    for (const s of level.sources) {
      if (!s.pulse) continue;
      const p = s.pulse;
      if (!Number.isInteger(p.period) || p.period < 1 || !Number.isInteger(p.on) ||
          p.on < 0 || p.on > p.period || (p.offset != null && !Number.isInteger(p.offset))) {
        throw new TypeError('Пульс источника задаётся целыми period > 0, 0 ≤ on ≤ period и offset.');
      }
    }
    for (const condition of [level.goal].concat(level.doors.map(d => d.requires))) {
      if (condition.receivers.some(id => !level.receivers.some(r => r.id === id)) ||
          condition.plates.some(id => !level.plates.some(p => p.id === id))) {
        throw new TypeError('Условие двери или выхода ссылается на отсутствующий объект.');
      }
    }
    return level;
  }

  function event(state, type, message, extra) {
    const item = Object.assign({ type, message }, extra || {});
    state.events.push(item);
    state.lastEvent = item;
    return item;
  }

  function beginCommand(state, type, direction) {
    state.events = [];
    state.lastEvent = null;
    const action = { type, tick: state.tick, cycle: state.cycles };
    if (type === 'tick') action.direction = direction;
    state.trace.push(action);
  }

  function sourceActive(source, tickIndex) {
    if (!source.pulse) return true;
    const p = source.pulse;
    const phase = ((tickIndex + (p.offset || 0)) % p.period + p.period) % p.period;
    return phase < p.on;
  }

  function ghostPositions(state) {
    return state.echoes.map(echo => {
      const index = Math.min(state.tick, echo.frames.length - 1);
      const p = echo.frames[Math.max(0, index)];
      return { id: echo.id, x: p.x, y: p.y };
    });
  }

  function clearLine(level, a, b) {
    const distance = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if ((a.x !== b.x && a.y !== b.y) || distance > LINK_RANGE) return false;
    if (distance === 0) return true;
    const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
    for (let step = 1; step < distance; step++) {
      if (wall(level, { x: a.x + dx * step, y: a.y + dy * step })) return false;
    }
    return true;
  }

  function conditionsMet(condition, receivers, plates) {
    return condition.receivers.every(id => Boolean(receivers[id])) &&
      condition.plates.every(id => Boolean(plates[id]));
  }

  /* Pure snapshot. In particular, repeatedly calling this never charges a receiver. */
  function getPower(state) {
    const level = state.level;
    const ghosts = ghostPositions(state);
    const actors = [{ id: 'player', type: 'player', x: state.player.x, y: state.player.y }]
      .concat(ghosts.map(p => ({ id: 'echo:' + p.id, type: 'echo', x: p.x, y: p.y, echoId: p.id })));
    const nodes = level.sources.map(s => ({
      id: 'source:' + s.id, objectId: s.id, type: 'source', x: s.x, y: s.y,
      active: sourceActive(s, state.tick), powered: false
    })).concat(level.receivers.map(r => ({
      id: 'receiver:' + r.id, objectId: r.id, type: 'receiver', x: r.x, y: r.y,
      powered: false
    })), actors.filter(a => !level.insulators.some(p => same(p, a)))
      .map(a => Object.assign({ powered: false }, a)));
    const neighbours = nodes.map(() => []);
    const edges = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (!clearLine(level, nodes[i], nodes[j])) continue;
        neighbours[i].push(j); neighbours[j].push(i);
        edges.push([i, j]);
      }
    }
    const reached = new Set(), queue = [];
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].type === 'source' && nodes[i].active) {
        reached.add(i); queue.push(i);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      for (const next of neighbours[queue[head]]) {
        if (!reached.has(next)) { reached.add(next); queue.push(next); }
      }
    }
    nodes.forEach((node, i) => { node.powered = reached.has(i); });
    const receiverLive = {}, receiverPowered = {}, plates = {}, doorOpen = {};
    for (const receiver of level.receivers) {
      receiverLive[receiver.id] = nodes.some(n => n.id === 'receiver:' + receiver.id && n.powered);
      receiverPowered[receiver.id] = receiver.latch ? Boolean(state.latched[receiver.id]) : receiverLive[receiver.id];
    }
    for (const plate of level.plates) {
      plates[plate.id] = actors.some(a => same(a, plate));
    }
    for (const door of level.doors) {
      doorOpen[door.id] = conditionsMet(door.requires, receiverPowered, plates);
    }
    const links = edges.map(([i, j]) => ({
      from: { id: nodes[i].id, x: nodes[i].x, y: nodes[i].y },
      to: { id: nodes[j].id, x: nodes[j].x, y: nodes[j].y },
      powered: reached.has(i) && reached.has(j)
    }));
    return { nodes, links, receiverLive, receiverPowered, plates, doorOpen, ghostPositions: ghosts };
  }

  function refresh(state) {
    const power = getPower(state);
    state.power = power;
    for (const key of ['nodes', 'links', 'receiverLive', 'receiverPowered', 'plates', 'doorOpen', 'ghostPositions']) {
      state[key] = power[key];
    }
    return power;
  }

  function chargeReceivers(state) {
    const power = getPower(state);
    for (const r of state.level.receivers) {
      if (!r.latch) continue;
      if (state.latched[r.id]) { state.charge[r.id] = r.chargeTicks; continue; }
      state.charge[r.id] = power.receiverLive[r.id] ? Math.min(r.chargeTicks, (state.charge[r.id] || 0) + 1) : 0;
      if (state.charge[r.id] >= r.chargeTicks) {
        state.latched[r.id] = true;
        event(state, 'receiver-latched', 'Реле «' + (r.label || r.id) + '» зафиксировано.', { id: r.id });
      }
    }
    refresh(state);
  }

  function createState(input) {
    const level = normalizeLevel(input);
    const state = {
      level, player: point(level.start), tick: 0,
      echoes: [], recording: [point(level.start)], status: 'playing',
      moves: 0, cycles: 1, ticksTotal: 0, commits: 0, maxEchoes: 0, nextEchoId: 1,
      latched: {}, charge: {}, collectedLogs: {},
      plates: {}, receiverLive: {}, receiverPowered: {}, doorOpen: {},
      nodes: [], links: [], ghostPositions: [], events: [], lastEvent: null, trace: []
    };
    for (const r of level.receivers) {
      state.latched[r.id] = false;
      state.charge[r.id] = 0;
    }
    refresh(state);
    return state;
  }

  function restartInternal(state, reason) {
    state.player = point(state.level.start);
    state.tick = 0;
    state.recording = [point(state.player)];
    state.cycles++;
    for (const receiver of state.level.receivers) {
      if (!state.latched[receiver.id]) state.charge[receiver.id] = 0;
    }
    refresh(state);
    event(state, 'cycle-restarted', 'Новый цикл. Эхо повторяют свои маршруты.', { reason, cycle: state.cycles });
  }

  function saveEcho(state, automatic) {
    if (state.echoes.length >= MAX_ECHOES) return false;
    const frames = state.recording.map(point);
    const last = point(frames[frames.length - 1]);
    while (frames.length < CYCLE_TICKS + 1) frames.push(point(last));
    const echo = { id: state.nextEchoId++, frames: frames.slice(0, CYCLE_TICKS + 1), recordedTicks: state.tick, automatic: Boolean(automatic) };
    state.echoes.push(echo);
    state.commits++;
    state.maxEchoes = Math.max(state.maxEchoes, state.echoes.length);
    event(state, 'echo-created', 'Эхо ' + state.echoes.length + ' запомнило маршрут.', { id: echo.id, count: state.echoes.length, automatic: Boolean(automatic) });
    return true;
  }

  function tick(state, direction) {
    if (state.status !== 'playing') return state;
    if (direction == null || direction === 'wait') direction = null;
    if (direction !== null && !Object.prototype.hasOwnProperty.call(DIRECTIONS, direction)) {
      throw new TypeError('Направление должно быть up, down, left, right или null.');
    }
    beginCommand(state, 'tick', direction);
    const before = refresh(state);
    if (direction) {
      const delta = DIRECTIONS[direction];
      const target = { x: state.player.x + delta.x, y: state.player.y + delta.y };
      const door = state.level.doors.find(d => same(d, target));
      if (!wall(state.level, target) && (!door || before.doorOpen[door.id])) {
        state.player = target;
        state.moves++;
      } else {
        event(state, 'blocked', door ? 'Проход пока закрыт.' : 'Здесь корпус станции.', { x: target.x, y: target.y });
      }
    }
    state.tick++;
    state.ticksTotal++;
    state.recording.push(point(state.player));
    chargeReceivers(state);
    for (const log of state.level.logs) {
      if (!state.collectedLogs[log.id] && same(state.player, log)) {
        state.collectedLogs[log.id] = true;
        event(state, 'log-found', log.text || '', { id: log.id, title: log.title || 'Запись смены', text: log.text || '' });
      }
    }
    if (same(state.player, state.level.exit) && conditionsMet(state.level.goal, state.receiverPowered, state.plates)) {
      state.status = 'won';
      event(state, 'won', 'Контур восстановлен. Отсек пройден.', { levelId: state.level.id });
      return state;
    }
    if (state.tick >= CYCLE_TICKS) {
      const added = saveEcho(state, true);
      restartInternal(state, added ? 'auto-record' : 'auto-limit');
    }
    return state;
  }

  function commitEcho(state) {
    if (state.status !== 'playing') return state;
    beginCommand(state, 'commit');
    if (!saveEcho(state, false)) {
      event(state, 'echo-limit', 'Уже записаны три эха. Удали последнее или начни новый цикл.', { count: state.echoes.length, limit: MAX_ECHOES });
      return state;
    }
    restartInternal(state, 'commit');
    return state;
  }

  function restartCycle(state) {
    if (state.status !== 'playing') return state;
    beginCommand(state, 'restart');
    restartInternal(state, 'manual');
    return state;
  }

  function undoEcho(state) {
    if (state.status !== 'playing') return state;
    beginCommand(state, 'undo');
    if (!state.echoes.length) {
      event(state, 'echo-empty', 'Сохранённых эхо пока нет.');
      return state;
    }
    const removed = state.echoes.pop();
    event(state, 'echo-removed', 'Последнее эхо удалено.', { id: removed.id, count: state.echoes.length });
    restartInternal(state, 'undo');
    return state;
  }

  function resetState(level) {
    return createState(level);
  }

  function exportTrace(state) {
    return copy({
      schema: 'echo-shift-trace-v1', levelId: state.level.id,
      tickSeconds: TICK_SECONDS, cycleTicks: CYCLE_TICKS,
      status: state.status, tick: state.tick, player: state.player,
      stats: { cycles: state.cycles, ticks: state.ticksTotal, moves: state.moves, commits: state.commits, maxEchoes: state.maxEchoes },
      echoes: state.echoes, recording: state.recording,
      latched: state.latched, charge: state.charge, collectedLogs: state.collectedLogs,
      actions: state.trace
    });
  }

  return Object.freeze({
    TICK_SECONDS, CYCLE_TICKS, CYCLE_SECONDS, MAX_ECHOES, LINK_RANGE, DIRECTIONS,
    createState, tick, commitEcho, restartCycle, undoEcho, resetState, getPower, exportTrace,
    sourceActive
  });
});

