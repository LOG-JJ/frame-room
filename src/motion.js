// Small motion toolkit: sliding indicators, FLIP morphs for the paper and the photo strip,
// smoothed pointer tilt and value tweens. Everything degrades to an instant change when the
// person prefers reduced motion.
const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => reduceQuery.matches;
export const curves = {
  standard: 'cubic-bezier(.2, 0, 0, 1)',
  out: 'cubic-bezier(.05, .7, .1, 1)',
  in: 'cubic-bezier(.3, 0, .8, .15)',
};
// JS counterpart of the "out" curve for rAF-driven tweens.
export const easeOut = t => 1 - (1 - t) ** 4;
export const easeInOut = t => t < .5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2;

export function markMotionReady() {
  // Two frames: the first paint must not run entrance transitions for content that is already there.
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('motion-ready')));
  const pressed = new Map();
  document.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') return;
    const control = event.target.closest('.tabs button:not(:disabled), .segments label, .mode');
    if (!control) return;
    pressed.set(event.pointerId, { control, bounds: control.getBoundingClientRect() });
    control.classList.add('is-pressed');
  }, true);
  function release(event) {
    pressed.get(event.pointerId)?.control.classList.remove('is-pressed');
    pressed.delete(event.pointerId);
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(type, release, true);
  document.addEventListener('pointermove', event => {
    const bounds = pressed.get(event.pointerId)?.bounds;
    if (bounds && (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom)) release(event);
  }, true);
}

const panelMotions = new WeakMap();

// Keep a single panel in the layout so entering and leaving content cannot resize the editor together.
export function swapPanel(outgoing, incoming, swap) {
  const host = incoming.parentElement;
  const style = outgoing ? getComputedStyle(outgoing) : null;
  const opacity = style?.opacity ?? 1;
  const translate = style?.translate ?? 'none';
  panelMotions.get(host)?.cancel();
  panelMotions.delete(host);
  if (!outgoing || outgoing === incoming || reducedMotion()) { swap(); return; }

  const exit = outgoing.animate([{ opacity, translate }, { opacity: 0, translate: '0 -4px' }], {
    duration: 85, easing: curves.standard, fill: 'forwards',
  });
  panelMotions.set(host, exit);
  exit.finished.then(() => {
    if (panelMotions.get(host) !== exit) return;
    swap();
    exit.cancel();
    const enter = incoming.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], {
      duration: 170, easing: curves.out,
    });
    panelMotions.set(host, enter);
    const clear = () => { if (panelMotions.get(host) === enter) panelMotions.delete(host); };
    enter.finished.then(clear, clear);
  }, () => {});
}

/* Sliding indicators ------------------------------------------------------------------------- */
const indicators = new Set();

export function attachIndicator(container, active, className = '') {
  const mark = document.createElement('span');
  mark.className = ('seg-indicator ' + className).trim();
  mark.setAttribute('aria-hidden', 'true');
  container.prepend(mark);
  let placed = false;
  let last = '';
  function place(instant = false) {
    const target = active();
    if (!target || !container.offsetWidth || !target.offsetWidth) {
      mark.style.opacity = '0';
      if (!container.offsetWidth) { placed = false; mark.classList.remove('is-placed'); }
      return;
    }
    const box = [target.offsetLeft, target.offsetTop, target.offsetWidth, target.offsetHeight];
    let node = target.offsetParent;
    // Targets nested in non-positioned wrappers still report offsets against the container.
    while (node && node !== container && container.contains(node)) {
      box[0] += node.offsetLeft;
      box[1] += node.offsetTop;
      node = node.offsetParent;
    }
    const key = box.join(',');
    if (instant || !placed) {
      mark.classList.remove('is-placed');
    }
    if (key !== last || mark.style.opacity !== '1') {
      mark.style.translate = box[0] + 'px ' + box[1] + 'px';
      mark.style.width = box[2] + 'px';
      mark.style.height = box[3] + 'px';
      mark.style.opacity = '1';
      last = key;
    }
    if (instant || !placed) {
      void mark.offsetWidth;
      mark.classList.add('is-placed');
      placed = true;
    }
  }
  const entry = { place };
  indicators.add(entry);
  new ResizeObserver(() => place(true)).observe(container);
  new MutationObserver(records => {
    if (records.some(record => record.target !== mark)) place();
  }).observe(container, { subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-pressed', 'aria-current', 'class'] });
  container.addEventListener('change', () => place());
  place(true);
  return place;
}

export function refreshIndicators() {
  for (const entry of indicators) entry.place();
}

/* Range fill ------------------------------------------------------------------------------- */
function paintRange(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const ratio = max > min ? (Number(input.value) - min) / (max - min) : 0;
  input.style.setProperty('--fill', Math.max(0, Math.min(1, ratio)) * 100 + '%');
}
export function paintRanges(root = document) {
  for (const input of root.querySelectorAll('input[type="range"]')) paintRange(input);
}
export function setupRanges() {
  document.addEventListener('input', event => { if (event.target.type === 'range') paintRange(event.target); }, true);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches('input[type="range"]')) paintRange(node);
        else paintRanges(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  paintRanges();
}

/* Paper morph ------------------------------------------------------------------------------ */
// Captures the paper as it looks right now (including any morph still in flight) so the next
// render can start from exactly that pose instead of jumping.
export function capturePaper(canvas, paper, stage) {
  if (reducedMotion() || paper.hidden || !canvas.isConnected || !canvas.width || !canvas.height) return null;
  const w = canvas.offsetWidth;
  const h = canvas.offsetHeight;
  if (w < 2 || h < 2) return null;
  const rect = canvas.getBoundingClientRect();
  const style = getComputedStyle(paper);
  const angle = style.rotate === 'none' ? 0 : Number.parseFloat(style.rotate) || 0;
  const scale = style.scale === 'none' ? [1, 1] : style.scale.split(' ').map(Number.parseFloat);
  return {
    canvas, stage, stageRect: stage.getBoundingClientRect(), w, h, angle,
    sx: scale[0] || 1, sy: scale[1] ?? scale[0] ?? 1, opacity: Number(style.opacity),
    cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2,
  };
}

function makeGhost(capture, lifted) {
  const { canvas, stage, stageRect, w, h, cx, cy } = capture;
  const ghost = document.createElement('canvas');
  ghost.width = canvas.width;
  ghost.height = canvas.height;
  ghost.getContext('2d').drawImage(canvas, 0, 0);
  ghost.className = 'paper-ghost' + (lifted ? ' lifted' : '');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    left: cx - stageRect.left - w / 2 + 'px', top: cy - stageRect.top - h / 2 + 'px', width: w + 'px', height: h + 'px',
    rotate: capture.angle + 'deg', scale: capture.sx + ' ' + capture.sy,
  });
  stage.append(ghost);
  return ghost;
}

function dissolve(ghost, from, duration, delay = 0) {
  ghost.animate([{ opacity: from }, { opacity: 0 }], { duration, delay, easing: curves.standard, fill: 'both' })
    .finished.then(() => ghost.remove(), () => ghost.remove());
}

// Stops the previous morph and returns the paper to its resting transform before measuring.
export function settlePaper(paper) {
  for (const animation of paper.getAnimations()) if (animation.id === 'paper-morph') animation.cancel();
}

// kind: 'morph' (cross-fade between layouts), 'zoom' (same picture, new scale),
// 'slide' (next/previous photo, dir = ±1), 'rotate' (quarter turn, dir = ±1).
export function playPaper(paper, canvas, capture, kind = 'morph', dir = 1) {
  if (!capture) return;
  if (kind === 'exit') {
    const ghost = makeGhost(capture, true);
    ghost.animate([
      { translate: '0px 0px' },
      { translate: '0px 14px', scale: capture.sx * .94 + ' ' + capture.sy * .94 },
    ], { duration: 320, easing: curves.in, fill: 'forwards' });
    dissolve(ghost, capture.opacity, 280);
    return;
  }
  const to = canvas.getBoundingClientRect();
  const W = canvas.offsetWidth;
  const H = canvas.offsetHeight;
  if (!W || !H) return;
  const { w, h, sx, sy, angle } = capture;
  const dx = capture.cx - (to.left + to.width / 2);
  const dy = capture.cy - (to.top + to.height / 2);
  const shown = [w * sx, h * sy];
  const options = { id: 'paper-morph', easing: curves.out };
  const start = { translate: dx + 'px ' + dy + 'px' };
  const rest = { translate: '0px 0px', rotate: '0deg', scale: '1 1' };

  if (kind === 'slide') {
    // Pager: the two sheets sit side by side on one strip and travel together, fully opaque, by one
    // stage width (or more if the sheets are wider), so the old one leaves the stage as the new one arrives.
    const ghost = makeGhost(capture, true);
    const pitch = Math.max(capture.stageRect.width, shown[0] / 2 + W / 2 + 48) * dir;
    const glide = { duration: 620, easing: curves.standard };
    ghost.animate([
      { translate: '0px 0px' },
      { translate: -dx - pitch + 'px ' + -dy + 'px' },
    ], { ...glide, fill: 'forwards' }).finished.then(() => ghost.remove(), () => ghost.remove());
    // Only a sheet still on screen at the end (a zoomed one) needs to fade; this is invisible otherwise.
    ghost.animate([{ opacity: capture.opacity }, { opacity: capture.opacity, offset: .75 }, { opacity: 0 }], { ...glide, easing: 'linear', fill: 'forwards' });
    paper.animate([{ translate: dx + pitch + 'px ' + dy + 'px' }, { translate: '0px 0px' }], { ...options, ...glide });
    return;
  }

  if (kind === 'rotate') {
    // The new render is the old one turned a quarter; start it turned back and let it swing in.
    const turn = 90 * dir;
    paper.animate([
      { ...start, rotate: angle - turn + 'deg', scale: shown[1] / W + ' ' + shown[0] / H },
      rest,
    ], { ...options, duration: 640 });
    const ghost = makeGhost(capture, false);
    ghost.animate([
      { translate: '0px 0px' },
      { translate: -dx + 'px ' + -dy + 'px', rotate: turn + 'deg', scale: H / w + ' ' + W / h },
    ], { duration: 640, easing: curves.out, fill: 'forwards' });
    dissolve(ghost, capture.opacity, 300);
    return;
  }

  const moved = Math.abs(dx) > .5 || Math.abs(dy) > .5 || Math.abs(shown[0] - W) > .5 || Math.abs(shown[1] - H) > .5 || Math.abs(angle) > .1;
  if (moved) {
    paper.animate([
      { ...start, rotate: angle + 'deg', scale: shown[0] / W + ' ' + shown[1] / H },
      rest,
    ], { ...options, duration: kind === 'zoom' ? 480 : 560 });
  }
  if (kind === 'zoom') return;

  // Cross-fade: the previous render rides on top, follows the new bounds and dissolves.
  const ghost = makeGhost(capture, false);
  if (moved) {
    ghost.animate([
      { translate: '0px 0px' },
      { translate: -dx + 'px ' + -dy + 'px', rotate: '0deg', scale: W / w + ' ' + H / h },
    ], { duration: 560, easing: curves.out, fill: 'forwards' });
  }
  dissolve(ghost, capture.opacity, moved ? 400 : 280);
}

/* Photo strip FLIP -------------------------------------------------------------------------- */
export function measureList(items) {
  const rects = new Map();
  for (const item of items) rects.set(item.dataset.id ?? item, item.getBoundingClientRect());
  return rects;
}

// FLIP for re-rendered lists. `current` pairs a stable key (any object) with its new node; `before`
// maps keys to their rects from before the DOM change. Nested items (a chip inside a moving card)
// only animate their own share of the movement.
export function flip({
  host, before, current, leaving = [], followers = [], enter, leave, firstEnter = false, stagger = 40, duration = 460, easing = curves.out,
}) {
  if (reducedMotion() || !host.isConnected) { for (const [node] of leaving) node.remove(); return; }
  const valid = rect => Boolean(rect && (rect.width || rect.height));
  const incremental = firstEnter || current.some(([key]) => valid(before.get(key)));
  const items = [
    ...current.map(([key, node]) => ({ node, old: before.get(key) })),
    ...followers.map(([node, old]) => ({ node, old, follower: true })),
  ];
  for (const { node } of items) {
    for (const animation of node.getAnimations()) if (animation.id?.startsWith('flip')) animation.cancel();
  }
  const deltas = new Map();
  for (const { node, old } of items) {
    if (!valid(old)) continue;
    const now = node.getBoundingClientRect();
    deltas.set(node, [old.left - now.left, old.top - now.top]);
  }
  const entering = new Set();
  let order = 0;
  for (const { node, follower } of items) {
    const delta = deltas.get(node);
    let parent = node.parentElement;
    while (parent && parent !== host && !deltas.has(parent) && !entering.has(parent)) parent = parent.parentElement;
    if (delta) {
      const outer = parent && parent !== host ? deltas.get(parent) : null;
      const dx = delta[0] - (outer?.[0] ?? 0);
      const dy = delta[1] - (outer?.[1] ?? 0);
      if (Math.abs(dx) > .5 || Math.abs(dy) > .5) {
        node.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0px 0px' }], { id: 'flip', duration, easing });
      }
    } else if (incremental && enter && !follower && !(parent && entering.has(parent))) {
      entering.add(node);
      const spec = enter(node);
      if (spec) {
        node.animate(spec.keyframes, {
          id: 'flip-enter', duration: 420, easing: curves.out, fill: 'backwards', delay: Math.min(order++, 10) * stagger, ...spec.options,
        });
      }
    }
  }
  const hostRect = host.getBoundingClientRect();
  for (const [index, [node, old]] of leaving.entries()) {
    for (const animation of node.getAnimations()) animation.cancel();
    if (!valid(old)) { node.remove(); continue; }
    node.classList.add('flip-leaving');
    node.inert = true;
    node.setAttribute('aria-hidden', 'true');
    Object.assign(node.style, {
      left: old.left - hostRect.left - host.clientLeft + host.scrollLeft + 'px',
      top: old.top - hostRect.top - host.clientTop + host.scrollTop + 'px',
      width: old.width + 'px', height: old.height + 'px',
    });
    host.append(node);
    const keyframes = leave?.(node) ?? [{ opacity: 1, scale: 1 }, { opacity: 0, scale: .9 }];
    node.animate(keyframes, { duration: 240, easing: curves.in, delay: Math.min(index, 10) * 25, fill: 'both' })
      .finished.then(() => node.remove(), () => node.remove());
  }
}

export function animateList({ host, before, nodes, leaving = [], followers = [] }) {
  flip({
    host, before, current: nodes.map(node => [node.dataset.id, node]), leaving, followers, firstEnter: true, stagger: 45,
    enter: () => ({ keyframes: [{ opacity: 0, scale: .86, translate: '0 8px' }, { opacity: 1, scale: 1, translate: '0 0' }], options: { duration: 460 } }),
    leave: () => [{ opacity: 1, scale: 1, translate: '0 0' }, { opacity: 0, scale: .82, translate: '0 10px' }],
  });
}

// Keep search results and saved presets brief, even when many rows change at once.
export function replaceListRows(host, nodes) {
  const old = [...host.children].filter(node => !node.classList.contains('flip-leaving'));
  const changed = nodes.length !== old.length || nodes.some((node, index) => node.dataset.id !== old[index]?.dataset.id);
  if (!changed || reducedMotion() || !host.getClientRects().length) { host.replaceChildren(...nodes); return; }
  if (Math.max(old.length, nodes.length) > 60) {
    host.replaceChildren(...nodes);
    for (const animation of host.getAnimations()) if (animation.id === 'list-results') animation.cancel();
    host.animate([{ opacity: .65 }, { opacity: 1 }], { id: 'list-results', duration: 140 });
    return;
  }
  const before = measureList(old);
  const keys = new Set(nodes.map(node => node.dataset.id));
  const leaving = old.filter(node => !keys.has(node.dataset.id)).map(node => [node, before.get(node.dataset.id)]);
  host.replaceChildren(...nodes);
  flip({
    host, before, current: nodes.map(node => [node.dataset.id, node]), leaving, firstEnter: true, stagger: 0, duration: 175,
    enter: () => ({ keyframes: [{ opacity: 0, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], options: { duration: 150 } }),
    leave: () => [{ opacity: 1 }, { opacity: 0 }],
  });
}

/* Smoothed tilt ----------------------------------------------------------------------------- */
// Pointer events arrive unevenly; following the target with an exponential filter keeps
// the paper's lean continuous and lets it ease back to rest.
export function smoothedPair(apply, time = 110) {
  const value = [0, 0];
  const target = [0, 0];
  let frame = 0;
  let last = 0;
  function step(now) {
    const dt = Math.min(64, now - (last || now - 16));
    last = now;
    const k = 1 - Math.exp(-dt / time);
    value[0] += (target[0] - value[0]) * k;
    value[1] += (target[1] - value[1]) * k;
    const done = Math.abs(target[0] - value[0]) < .004 && Math.abs(target[1] - value[1]) < .004;
    if (done) { value[0] = target[0]; value[1] = target[1]; }
    apply(value[0], value[1]);
    frame = done ? 0 : requestAnimationFrame(step);
  }
  return (x, y) => {
    if (!frame && x === value[0] && y === value[1]) return;
    target[0] = x;
    target[1] = y;
    if (reducedMotion()) { value[0] = x; value[1] = y; apply(x, y); return; }
    if (!frame) { last = 0; frame = requestAnimationFrame(step); }
  };
}

/* Value tween ------------------------------------------------------------------------------- */
const tweens = new Map();
export function tween(key, from, to, apply, { duration = 520, easing = easeOut } = {}) {
  cancelAnimationFrame(tweens.get(key) ?? 0);
  if (reducedMotion() || from === to) { tweens.delete(key); apply(to, true); return; }
  const start = performance.now();
  const frame = now => {
    const t = Math.min(1, (now - start) / duration);
    const done = t >= 1;
    apply(done ? to : from + (to - from) * easing(t), done);
    if (done) tweens.delete(key);
    else tweens.set(key, requestAnimationFrame(frame));
  };
  tweens.set(key, requestAnimationFrame(frame));
}
export function stopTween(key) {
  cancelAnimationFrame(tweens.get(key) ?? 0);
  tweens.delete(key);
}

/* Theme ------------------------------------------------------------------------------------- */
export function swapTheme(apply) {
  const root = document.documentElement;
  if (reducedMotion() || !document.startViewTransition) { apply(); return; }
  root.dataset.themeSwap = '';
  const transition = document.startViewTransition(apply);
  transition.finished.finally(() => { delete root.dataset.themeSwap; });
}
