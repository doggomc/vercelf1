let customSelectSequence = 0;

/** Turn a native select into the branded dropdown. The select stays in the DOM as the value
 *  source — the page keeps setting its value and listening for `change` — while a button and a
 *  listbox of its own are what the visitor sees and uses. */
export function enhanceSelect(select: HTMLSelectElement) {
  if (!select || select.dataset.customEnhanced === 'true') return;
  select.dataset.customEnhanced = 'true';
  const shell = document.createElement('div');
  shell.className = 'select-shell';
  select.parentNode.insertBefore(shell, select);
  shell.appendChild(select);

  const menuId = `custom-select-menu-${++customSelectSequence}`;
  const valueId = `${select.id || menuId}-value`;
  const label = select.id ? document.querySelector<HTMLElement>(`label[for="${select.id}"]`) : null;
  if (label && !label.id) label.id = `${select.id}-label`;
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'select-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', menuId);
  /* The button is named by the page's own label and by the value it shows: "Season 2024". */
  if (label) trigger.setAttribute('aria-labelledby', `${label.id} ${valueId}`);
  trigger.innerHTML = `<span class="select-value" id="${valueId}"></span><span class="select-chevron" aria-hidden="true"></span>`;

  const menu = document.createElement('div');
  menu.className = 'select-menu';
  menu.id = menuId;
  menu.setAttribute('role', 'listbox');
  if (label) menu.setAttribute('aria-labelledby', label.id);
  menu.hidden = true;
  shell.insertBefore(trigger, select);
  shell.appendChild(menu);

  select.classList.add('native-select-source');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  /* A page that hid its native select until this ran shows the button in its place. */
  select.closest('.is-pending')?.classList.remove('is-pending');

  let optionButtons: HTMLButtonElement[] = [];
  let closing = 0;
  /* A season that takes a moment to load disables the switcher while it does, and a disabled
     button cannot hold the focus: the focus goes back to it when it is enabled again. */
  let refocus = false;

  const getAvailableIndex = (start, direction) => {
    let index = start;
    while (index >= 0 && index < optionButtons.length) {
      const option = optionButtons[index];
      if (!option.disabled && !option.hidden) return index;
      index += direction;
    }
    return -1;
  };

  const close = (focusTrigger) => {
    window.clearTimeout(closing);
    trigger.setAttribute('aria-expanded', 'false');
    shell.classList.remove('is-open');
    shell.closest('.sel')?.classList.remove('is-open');
    shell.closest('.deck-box')?.classList.remove('has-open-menu');
    shell.closest('.deck')?.classList.remove('has-open-menu');
    if (focusTrigger) trigger.focus();
    if (menu.hidden) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      menu.hidden = true;
      menu.classList.remove('is-closing');
      return;
    }
    /* The menu leaves the way it came: it fades where it stands, then is taken out of the page. */
    menu.classList.add('is-closing');
    closing = window.setTimeout(() => { menu.hidden = true; menu.classList.remove('is-closing'); }, 150);
  };

  const sync = () => {
    const selected = select.options[select.selectedIndex];
    const value = trigger.querySelector<HTMLElement>('.select-value');
    if (value) value.textContent = selected?.textContent || 'Select an option';
    trigger.disabled = select.disabled || !select.options.length;
    if (!trigger.disabled && refocus) { refocus = false; trigger.focus(); }
    menu.replaceChildren();
    optionButtons = [];
    [...select.options].forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'select-option';
      button.textContent = option.textContent;
      button.dataset.value = option.value;
      button.dataset.index = String(index);
      /* The order an option comes in at, for the stylesheet's staggered entrance. */
      button.style.setProperty('--i', String(index));
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(index === select.selectedIndex));
      button.disabled = Boolean(option.disabled);
      button.hidden = Boolean(option.hidden);
      if (option.disabled) button.classList.add('is-disabled');
      button.addEventListener('click', () => {
        if (option.disabled || option.hidden) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
        close(false);
        if (trigger.disabled) refocus = true; else trigger.focus();
      });
      menu.appendChild(button);
      optionButtons.push(button);
    });
  };

  const open = (direction) => {
    if (trigger.disabled) return;
    window.clearTimeout(closing);
    sync();
    menu.classList.remove('is-closing', 'above');
    menu.hidden = false;
    const menuRect = menu.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const above = menuRect.bottom > innerHeight - 12 && shellRect.top > menuRect.height + 12;
    if (above) menu.classList.add('above');
    /* The stylesheet keeps the menu inside the room there is for it on this screen. */
    const room = above ? shellRect.top - 20 : innerHeight - shellRect.bottom - 20;
    menu.style.setProperty('--menu-max', `${Math.max(180, Math.floor(room))}px`);
    trigger.setAttribute('aria-expanded', 'true');
    shell.classList.add('is-open');
    shell.closest('.sel')?.classList.add('is-open');
    shell.closest('.deck-box')?.classList.add('has-open-menu');
    shell.closest('.deck')?.classList.add('has-open-menu');
    const selectedIndex = select.selectedIndex >= 0 ? select.selectedIndex : 0;
    const step = direction || 0;
    const target = step ? getAvailableIndex(selectedIndex + step, step) : getAvailableIndex(selectedIndex, 1);
    (optionButtons[target >= 0 ? target : selectedIndex] || optionButtons[0])?.focus();
  };

  trigger.addEventListener('click', () => {
    if (menu.hidden) open(0);
    else close(false);
  });

  trigger.addEventListener('keydown', (event) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      if (menu.hidden) open(event.key === 'ArrowUp' ? -1 : 1);
      else close(false);
    }
  });

  menu.addEventListener('keydown', (event) => {
    const current = optionButtons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(true);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      (document.activeElement as HTMLElement)?.click();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = getAvailableIndex(current + (event.key === 'ArrowDown' ? 1 : -1), event.key === 'ArrowDown' ? 1 : -1);
      if (next >= 0) optionButtons[next].focus();
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = getAvailableIndex(event.key === 'Home' ? 0 : optionButtons.length - 1, event.key === 'Home' ? 1 : -1);
      if (next >= 0) optionButtons[next].focus();
    }
  });

  /* A click anywhere else closes the menu, as it does on the page itself. */
  document.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !shell.contains(event.target as Node)) close(false);
  });

  select.addEventListener('change', sync);
  new MutationObserver(sync).observe(select, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'hidden', 'selected']
  });
  /* A page that sets the value itself — putting back the season it was showing after a failed
     load, say — has the button's label follow it without having to know about this shell. */
  const own = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (own?.get && own.set) {
    Object.defineProperty(select, 'value', {
      configurable: true,
      get: () => own.get!.call(select),
      set: (next: string) => { own.set!.call(select, next); sync(); },
    });
  }
  select._syncCustom = sync;
  sync();
}

export function setupCustomSelects() {
  document.querySelectorAll<HTMLSelectElement>('.sel > select').forEach(enhanceSelect);
  document.addEventListener('click', (event) => {
    document.querySelectorAll<HTMLElement>('.select-shell').forEach((shell) => {
      if (!shell.contains(event.target as Node)) {
        const trigger = shell.querySelector<HTMLElement>('.select-trigger');
        const menu = shell.querySelector<HTMLElement>('.select-menu');
        if (trigger && menu && !menu.hidden) {
          menu.hidden = true;
          trigger.setAttribute('aria-expanded', 'false');
          shell.classList.remove('is-open');
          shell.closest('.sel')?.classList.remove('is-open');
          shell.closest('.deck-box')?.classList.remove('has-open-menu');
          shell.closest('.deck')?.classList.remove('has-open-menu');
        }
      }
    });
  });
}
