const element = id => document.getElementById(id);

export function onPresetMenu(button, label, getActions) {
  let timer;
  let origin;
  let suppressClick = false;
  const clear = () => { clearTimeout(timer); timer = undefined; };
  const open = () => {
    const dialog = element('presetMenuDialog');
    if (dialog.open) return;
    element('presetMenuTitle').textContent = label;
    element('presetMenuActions').replaceChildren(...getActions().map(action => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'button bordered';
      option.textContent = action.label;
      option.disabled = Boolean(action.disabled);
      option.addEventListener('click', () => { dialog.close(); action.run(); });
      return option;
    }));
    dialog.showModal();
  };
  button.addEventListener('pointerdown', event => {
    suppressClick = false;
    if (event.button !== 0) return;
    origin = [event.clientX, event.clientY];
    clear();
    timer = setTimeout(() => { suppressClick = true; open(); }, 480);
  });
  button.addEventListener('pointermove', event => {
    if (timer && Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) > 8) clear();
  });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(event, clear);
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
    clear();
    open();
  });
  button.addEventListener('click', event => {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

export function openNumberAdjuster(options) {
  const dialog = element('adjustNumberDialog');
  let value = options.value;
  const precision = options.precision ?? 0;
  const readout = element('adjustNumberValue');
  const rails = [];
  function show() {
    readout.textContent = value.toFixed(precision) + (options.suffix ?? '');
    for (const rail of rails) {
      rail.setAttribute('aria-valuenow', value);
      rail.style.setProperty('--adjust-shift', -(value * (precision ? 12 : 1.2)) + 'px');
    }
  }
  function update(next) {
    const multiplier = 10 ** precision;
    value = Math.max(options.min, Math.min(options.max, Math.round(next * multiplier) / multiplier));
    show();
    options.onChange(value);
  }
  const rows = [['빠르게 조절', options.coarse], ['정밀 조절', options.fine]].map(([label, step]) => {
    const row = document.createElement('div');
    row.className = 'adjust-row';
    const title = document.createElement('span');
    title.textContent = label;
    const rail = document.createElement('div');
    rails.push(rail);
    rail.className = 'adjust-rail';
    rail.tabIndex = 0;
    rail.setAttribute('role', 'slider');
    rail.setAttribute('aria-label', label);
    rail.setAttribute('aria-valuemin', options.min);
    rail.setAttribute('aria-valuemax', options.max);
    let drag;
    rail.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = { x: event.clientX, value };
      rail.setPointerCapture(event.pointerId);
    });
    rail.addEventListener('pointermove', event => {
      if (drag && rail.hasPointerCapture(event.pointerId)) update(drag.value + Math.round((event.clientX - drag.x) / 8) * step);
    });
    rail.addEventListener('lostpointercapture', () => { drag = null; });
    rail.addEventListener('wheel', event => { event.preventDefault(); update(value + (event.deltaY < 0 ? step : -step)); }, { passive: false });
    rail.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Home') update(options.min);
      else if (event.key === 'End') update(options.max);
      else update(value + (event.key === 'ArrowUp' || event.key === 'ArrowRight' ? step : -step));
    });
    function stepButton(symbol, delta) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-btn bordered';
      button.textContent = symbol;
      button.setAttribute('aria-label', label + (delta > 0 ? ' 증가' : ' 감소'));
      button.addEventListener('click', () => update(value + delta));
      return button;
    }
    row.append(title, stepButton('−', -step), rail, stepButton('+', step));
    return row;
  });
  element('adjustNumberTitle').textContent = options.title;
  element('adjustNumberControls').replaceChildren(...rows);
  show();
  dialog.showModal();
  rails[0].focus();
}

element('closePresetMenu').addEventListener('click', () => element('presetMenuDialog').close());
for (const id of ['closeAdjustNumber', 'doneAdjustNumber']) element(id).addEventListener('click', () => element('adjustNumberDialog').close());
