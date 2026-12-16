/* TeX delimiters are matched in prose, never inside Markdown code. */
const MATH = new RegExp([
  String.raw`(?<![\\$])\$\$(?<displayDollars>(?:\\[\s\S]|[^\\])*?)\$\$`,
  String.raw`(?<!\\)\\\[(?<displayTex>(?:\\(?![\[\]])[\s\S]|[^\\])*?)\\\]`,
  String.raw`(?<!\\)\\\((?<inlineTex>(?:\\(?![()])[\s\S]|[^\\])*?)\\\)`,
  // A closing dollar adjacent to a following digit can be the start of a price.
  String.raw`(?<![\\$])\$(?![\s$])(?<inlineDollars>(?:\\[^\r\n]|[^\\$\r\n])+?)\$(?<!\s\$)(?![$\d])`,
].join('|'), 'g');
const CODE = /^ {0,3}(?<fence>\x60{3,}|~{3,})[^\r\n]*(?:\r?\n|$)|(?<![\\\x60])(?<inline>\x60+)(?!\x60)/gm;

function appendMath(target, text) {
  let cursor = 0;
  for (const match of text.matchAll(MATH)) {
    const { displayDollars, displayTex, inlineDollars, inlineTex } = match.groups;
    const display = displayDollars ?? displayTex;
    const formula = (display ?? inlineTex ?? inlineDollars).trim();
    if (!formula) continue;

    const node = document.createElement('span');
    if (display !== undefined) node.className = 'formula-display';
    try {
      window.katex.render(formula, node, {
        output: 'mathml',
        displayMode: display !== undefined,
        throwOnError: true,
        trust: false,
        strict: 'ignore',
        maxExpand: 300,
        maxSize: 30,
      });
    } catch {
      continue; // Preserve the original text when TeX cannot be rendered.
    }
    const before = text.slice(cursor, match.index);
    target.append(display === undefined ? before : before.replace(/(?:\r?\n[ \t]*)+$/, ''), node);
    cursor = match.index + match[0].length;
    if (display !== undefined) cursor += text.slice(cursor).match(/^(?:[ \t]*\r?\n)+/)?.[0].length ?? 0;
  }
  target.append(text.slice(cursor));
}

function showTranslation(target, text) {
  if (!window.katex) {
    target.textContent = text;
    return;
  }
  const content = document.createDocumentFragment();
  const code = new RegExp(CODE);
  let cursor = 0;
  for (let match; (match = code.exec(text));) {
    const { fence, inline } = match.groups;
    const end = fence
      ? new RegExp('^ {0,3}' + fence[0] + '{' + fence.length + ',}[ \\t]*(?=\\r?$)', 'gm')
      : new RegExp('(?<!\\x60)\\x60{' + inline.length + '}(?!\\x60)', 'g');
    end.lastIndex = code.lastIndex;
    const closing = end.exec(text);
    if (!fence && !closing) continue;

    appendMath(content, text.slice(cursor, match.index));
    const literal = document.createElement('code');
    cursor = closing ? end.lastIndex : text.length;
    literal.textContent = text.slice(match.index, cursor);
    content.append(literal);
    code.lastIndex = cursor;
  }
  appendMath(content, text.slice(cursor));
  target.replaceChildren(content);
}

const message = document.querySelector('main');
const copy = document.querySelector('#copy');
const pin = document.querySelector('#pin');
const title = document.querySelector('#window-title');
let pinLabel;
let unpinLabel;
let pinned = false;

function showPin() {
  pin.title = pinned ? unpinLabel : pinLabel;
  pin.setAttribute('aria-pressed', String(pinned));
  pin.setAttribute('aria-label', pinLabel);
}

window.selectionTranslation.onView((state) => {
  title.textContent = state.title;
  if (state.kind === 'result') showTranslation(message, state.message);
  else message.textContent = state.message;
  message.dataset.kind = state.kind;
  copy.hidden = state.kind !== 'result';
  copy.textContent = state.copy;
  pinLabel = state.pin;
  unpinLabel = state.unpin;
  showPin();
});
window.selectionTranslation.onCopied((label) => { copy.textContent = label; });
window.selectionTranslation.onPinChanged((value) => { pinned = value; showPin(); });
copy.addEventListener('click', () => window.selectionTranslation.copy());
pin.addEventListener('click', () => window.selectionTranslation.togglePin());
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.close();
});
