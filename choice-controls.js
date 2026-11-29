(function () {
  'use strict';

  let openMenu;
  const selectUpdates = new WeakMap();

  function addField(control) {
    const field = document.createElement('span');
    field.className = 'choice-field';
    control.before(field);
    field.append(control);
    return field;
  }

  function addMenu(field, control, onChoose, onPreview) {
    const list = document.createElement('span');
    list.className = 'choice-menu';
    list.id = control.id + '-options';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', control.getAttribute('aria-label') || control.labels[0].textContent.trim());
    list.hidden = true;
    control.setAttribute('aria-controls', list.id);
    control.setAttribute('aria-expanded', 'false');
    field.append(list);
    let items = [];
    let rows = [];
    let active = -1;

    function place() {
      const box = control.getBoundingClientRect();
      const below = document.documentElement.clientHeight - box.bottom - 12;
      const above = box.top - 12;
      const up = below < 160 && above > below;
      list.classList.toggle('choice-menu-above', up);
      list.style.maxHeight = Math.max(64, Math.min(248, up ? above : below)) + 'px';
    }

    function highlight(index) {
      const next = rows[index];
      if (!next || items[index].disabled) return;
      rows[active]?.classList.remove('choice-active');
      active = index;
      next.classList.add('choice-active');
      control.setAttribute('aria-activedescendant', next.id);
      if (next.offsetTop < list.scrollTop) list.scrollTop = next.offsetTop;
      const bottom = next.offsetTop + next.offsetHeight;
      if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
      onPreview?.(items[index]);
    }

    function close() {
      if (!list.hidden) onPreview?.(null);
      list.hidden = true;
      active = -1;
      control.setAttribute('aria-expanded', 'false');
      control.removeAttribute('aria-activedescendant');
      if (openMenu === menu) openMenu = null;
    }

    function show(options, initial = -1) {
      if (!options.length) return close();
      if (openMenu && openMenu !== menu) openMenu.close();
      items = options;
      active = -1;
      control.removeAttribute('aria-activedescendant');
      list.replaceChildren();
      let group;
      rows = items.map((item, index) => {
        const row = document.createElement('span');
        row.className = 'choice-option';
        row.id = list.id + '-' + index;
        row.dataset.index = String(index);
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(!!item.selected));
        if (item.disabled) row.setAttribute('aria-disabled', 'true');
        row.textContent = item.text;
        if (item.note) {
          const note = document.createElement('small');
          note.textContent = item.note;
          row.append(note);
        }
        if (item.group && item.group !== items[index - 1]?.group) {
          group = document.createElement('span');
          group.className = 'choice-group';
          group.setAttribute('role', 'group');
          group.setAttribute('aria-label', item.group);
          const heading = document.createElement('span');
          heading.className = 'choice-group-title';
          heading.setAttribute('aria-hidden', 'true');
          heading.textContent = item.group;
          group.append(heading);
          list.append(group);
        }
        (item.group ? group : list).append(row);
        return row;
      });
      list.hidden = false;
      list.scrollTop = 0;
      openMenu = menu;
      place();
      control.setAttribute('aria-expanded', 'true');
      highlight(initial);
    }

    function move(step, edge = false) {
      const start = edge || active < 0 ? (step > 0 ? -1 : items.length) : active;
      for (let index = start + step; index >= 0 && index < items.length; index += step) {
        if (!items[index].disabled) return highlight(index);
      }
    }

    function choose(index = active) {
      const item = items[index];
      if (!item || item.disabled) return false;
      close();
      onChoose(item);
      return true;
    }

    list.addEventListener('mousedown', (event) => {
      if (event.target.closest('[data-index]')) event.preventDefault();
    });
    list.addEventListener('click', (event) => {
      const row = event.target.closest('[data-index]');
      if (row) {
        event.preventDefault();
        control.focus({ preventScroll: true });
        choose(Number(row.dataset.index));
      }
    });
    list.addEventListener('pointerover', (event) => {
      const row = event.target.closest('[data-index]');
      if (row && event.pointerType === 'mouse') highlight(Number(row.dataset.index));
    });
    const menu = { field, close, show, move, highlight, choose, place, isOpen: () => !list.hidden };
    return menu;
  }

  function dispatchSelection(control) {
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function enhanceSelect(select) {
    const label = select.labels[0];
    const name = select.getAttribute('aria-label') || label?.firstChild.textContent.trim();
    const field = addField(select);
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = select.id + '-trigger';
    trigger.className = 'choice-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-label', name);
    const value = document.createElement('span');
    trigger.append(value);
    field.append(trigger);
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    if (label) label.htmlFor = trigger.id;
    const menu = addMenu(field, trigger, (item) => {
      if (select.selectedIndex === item.value) return;
      select.selectedIndex = item.value;
      dispatchSelection(select);
    }, select.hasAttribute('data-preview') ? item => {
      select.dispatchEvent(new CustomEvent('esdb:option-preview', {detail: item ? select.options[item.value]?.value : null}));
    } : undefined);

    function sync() {
      value.textContent = select.selectedOptions[0]?.label || '';
      trigger.disabled = select.disabled;
      menu.close();
    }

    function options() {
      return Array.from(select.options, (option, index) => ({
        text: option.label, value: index, disabled: option.disabled, selected: option.selected,
        group: option.parentElement.tagName === 'OPTGROUP' ? option.parentElement.label : null
      }));
    }

    function open() {
      menu.show(options(), select.selectedIndex);
    }

    trigger.addEventListener('click', () => menu.isOpen() ? menu.close() : open());
    let prefix = '';
    let lastTyped = 0;
    trigger.addEventListener('keydown', (event) => {
      const key = event.key;
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
        event.preventDefault();
        const wasOpen = menu.isOpen();
        if (!wasOpen) open();
        const edge = key === 'Home' || key === 'End';
        if (wasOpen || edge) menu.move(key === 'ArrowDown' || key === 'Home' ? 1 : -1, edge);
      } else if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        if (menu.isOpen()) menu.choose();
        else open();
      } else if (key === 'Escape' && menu.isOpen()) {
        event.preventDefault();
        menu.close();
      } else if (key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (!menu.isOpen()) open();
        const now = performance.now();
        prefix = (now - lastTyped < 650 ? prefix : '') + key.toLowerCase();
        lastTyped = now;
        const match = options().findIndex((item) => !item.disabled && item.text.toLowerCase().startsWith(prefix));
        if (match >= 0) menu.highlight(match);
      }
    });
    select.addEventListener('change', sync);
    select.form?.addEventListener('reset', () => queueMicrotask(sync));
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true });
    selectUpdates.set(select, sync);
    sync();
  }

  function geneInput(input) {
    const field = addField(input);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    let genes = [];
    let annotation = () => '';
    const menu = addMenu(field, input, (item) => {
      input.value = item.text;
      dispatchSelection(input);
      menu.close();
    });

    function update() {
      const query = input.value.trim().toLowerCase();
      const matches = [];
      const partial = [];
      for (const gene of genes) {
        if (gene.key.startsWith(query)) {
          matches.push(gene);
          if (matches.length === 10) break;
        } else if (partial.length < 10 && gene.key.includes(query)) {
          partial.push(gene);
        }
      }
      const suggestions = matches.concat(partial).slice(0, 10);
      menu.show(suggestions.map(({ symbol }) => ({ text: symbol, note: annotation(symbol) })));
    }

    input.addEventListener('input', update);
    input.addEventListener('focus', update);
    input.addEventListener('click', () => { if (!menu.isOpen()) update(); });
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (!menu.isOpen()) update();
        if (!menu.isOpen()) return;
        event.preventDefault();
        menu.move(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Escape' && menu.isOpen()) {
        event.preventDefault();
        menu.close();
      } else if (event.key === 'Enter') {
        if (menu.choose()) event.preventDefault();
        else menu.close();
      }
    });
    return (symbols, describe) => {
      genes = symbols.map((symbol) => ({ symbol, key: symbol.toLowerCase() }));
      annotation = describe || (() => '');
      menu.close();
    };
  }

  function closeOutside(event) {
    if (openMenu && !openMenu.field.contains(event.target)) openMenu.close();
  }

  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);
  window.addEventListener('resize', () => openMenu?.place());
  window.addEventListener('esdb:routechange', () => openMenu?.close());

  document.querySelectorAll('.completed-filters select, .rv-query select, .rv-section-cre select, #reg-group-layer, .scre-filters select').forEach(enhanceSelect);
  window.ESDBChoiceControls = { geneInput, refresh: (select) => selectUpdates.get(select)?.() };
})();
