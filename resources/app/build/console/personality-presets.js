const ENDPOINT = '/api/coopanion/personality-presets';

const zh = {
  title: '人格预设', intro: '切换时启用新的模型上下文。旧聊天仍可在「对话」页查看。',
  newPreset: '新建人格', name: '人格名称', content: '人格提示词',
  save: '保存预设', use: '切换', reapply: '重新开始', remove: '删除',
  current: '当前', initial: '原有的人格', empty: '还没有保存的人格。',
  busy: '正在应用人格…',
  saved: '已保存人格预设。', applied: (name) => '已切换到「' + name + '」。',
  confirm: (name) => '删除预设「' + name + '」？',
  blocked: '请先保存或撤销系统提示词中的未保存修改，再切换人格。',
  errors: { duplicate: '已有同名人格。', storage: '无法读写人格预设。', limit: '已达到 30 个人格的上限。', name: '请输入有效的人格名称。', content: '人格提示词太长。' },
};

const en = {
  title: 'Personality presets', intro: 'Switching starts a fresh model context. Earlier messages stay in Chat.',
  newPreset: 'New preset', name: 'Preset name', content: 'Personality prompt',
  save: 'Save preset', use: 'Switch', reapply: 'Start fresh', remove: 'Delete',
  current: 'Current', initial: 'Original personality', empty: 'No saved personalities yet.',
  busy: 'Applying personality…', saved: 'Preset saved.', applied: (name) => 'Switched to ' + name + '.',
  confirm: (name) => 'Delete the preset “' + name + '”?',
  blocked: 'Save or discard edits on this page before switching personalities.',
  errors: { duplicate: 'A preset with that name already exists.', storage: 'Could not access the saved presets.', limit: 'The limit is 30 presets.', name: 'Enter a valid preset name.', content: 'The personality prompt is too long.' },
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountPersonalityPresets(toolbar, { signal, button, current, draft, canSwitch, apply }) {
  const t = document.documentElement.lang.toLowerCase().startsWith('zh') ? zh : en;
  const panel = element('section', 'personality-presets');
  const title = element('h2', '', t.title);
  const list = element('ul', 'personality-list');
  const status = element('div', 'personality-status');
  status.setAttribute('role', 'status');
  const details = element('details');
  const form = element('form', 'personality-form');
  const name = element('input');
  name.required = true;
  name.maxLength = 48;
  name.placeholder = t.name;
  name.setAttribute('aria-label', t.name);
  const content = element('textarea');
  content.rows = 5;
  content.setAttribute('aria-label', t.content);
  const save = button(t.save);
  save.type = 'submit';
  form.append(name, content, save);
  details.append(element('summary', '', t.newPreset), form);
  panel.append(title, element('p', '', t.intro), list, details, status);
  toolbar.before(panel);

  let presets = [];
  let busy = false;
  let picked = null;
  let initialized = false;
  const displayName = (preset) => preset.name ?? t.initial;

  async function request(body) {
    const response = await fetch(ENDPOINT, {
      signal,
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (!response.ok) throw Error(t.errors[data.error] ?? t.errors.storage);
    presets = data.presets;
  }

  function render() {
    const doc = current();
    panel.hidden = !doc;
    name.disabled = content.disabled = save.disabled = busy;
    const active = presets.find((preset) => preset.id === picked && preset.content === doc?.content)
      ?? presets.find((preset) => preset.content === doc?.content);
    list.replaceChildren();
    if (!presets.length) list.append(element('li', 'personality-empty', t.empty));
    for (const preset of presets) {
      const row = element('li', 'personality-row');
      const label = element('span', 'personality-name', displayName(preset));
      if (preset === active) label.append(element('small', '', t.current));
      const use = button(preset === active ? t.reapply : t.use);
      use.disabled = busy;
      use.addEventListener('click', () => {
        if (!canSwitch()) { status.textContent = t.blocked; return; }
        void perform(async () => {
          status.textContent = t.busy;
          await apply(preset.content);
          picked = preset.id;
          status.textContent = t.applied(displayName(preset));
        });
      });
      const remove = button(t.remove);
      remove.disabled = busy;
      remove.addEventListener('click', () => {
        if (!window.confirm(t.confirm(displayName(preset)))) return;
        void perform(() => request({ action: 'remove', id: preset.id }));
      });
      row.append(label, use, remove);
      list.append(row);
    }
  }

  async function perform(action) {
    if (busy || signal.aborted) return;
    busy = true;
    status.textContent = '';
    render();
    try { await action(); }
    catch (error) { if (!signal.aborted) status.textContent = error.message; }
    finally { busy = false; if (!signal.aborted) render(); }
  }

  details.addEventListener('toggle', () => {
    if (details.open && !initialized) {
      content.value = draft() ?? current()?.content ?? '';
      initialized = true;
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void perform(async () => {
      await request({ action: 'save', name: name.value, content: content.value, baseline: current()?.content });
      name.value = '';
      details.open = false;
      initialized = false;
      status.textContent = t.saved;
    });
  });
  void perform(() => request());
  return { refresh: render, blocked: t.blocked };
}
