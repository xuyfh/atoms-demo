import type { DefaultTreeAdapterTypes as Tree } from 'parse5'

export type DesignMode = 'select' | 'text' | 'theme' | null
export type DesignTarget = { label: string; text: string; selector: string }

// Runs inside the opaque preview frame. Neither toggling modes nor hovering reloads the app.
export const designBridge = String.raw`
  document.documentElement.style.setProperty('--forma-editor-inset','56px');
  let mode = null, hovered = null;
  const mark = 'data-forma-' + channel;
  const sheet = document.createElement('style');
  const sections = () => [...document.querySelectorAll('h2,h3')].filter(el => el.offsetHeight && el.textContent.trim()).slice(0,30);
  window.addEventListener('load', () => send('sections', sections().map(el => el.textContent.trim().slice(0,40))), {once:true});
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.channel !== channel || event.data.type !== 'navigate') return;
    const index=event.data.index;
    if(!Number.isInteger(index))return;
    const target=index===0 ? document.body : sections()[index-1];
    target?.scrollIntoView({behavior:'smooth',block:'start'});
  });
  function highlight(element) {
    if (element === hovered) return;
    hovered?.removeAttribute(mark);
    hovered = element;
    hovered?.setAttribute(mark, '');
  }
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.channel !== channel || event.data.type !== 'design') return;
    const next = event.data.mode;
    mode = next === 'select' || next === 'text' ? next : null;
    highlight(null);
    if (!mode) return sheet.remove();
    sheet.textContent = 'body * { cursor:' + (mode === 'text' ? 'text' : 'crosshair') + ' !important } [' + mark + '] { outline:2px solid #4766ff !important;outline-offset:2px !important }';
    document.head.append(sheet);
  });
  function elementAt(target) {
    if (!(target instanceof Element) || target === document.body || !document.body?.contains(target)) return null;
    if (mode === 'select') return target.closest('button,a,[role="button"]') || target.closest('svg') || target;
    return target;
  }
  function selector(element) {
    const path = [];
    for (let el = element; el; el = el.parentElement) {
      if (el.id && document.getElementById(el.id) === el) {
        path.unshift('#' + CSS.escape(el.id));
        break;
      }
      if (el === document.body) { path.unshift('body'); break }
      let index = 1;
      for (let prev = el.previousElementSibling; prev; prev = prev.previousElementSibling) {
        if (prev.localName === el.localName) index++;
      }
      path.unshift(CSS.escape(el.localName) + ':nth-of-type(' + index + ')');
    }
    return path.join(' > ');
  }
  function locateText(el, x, y) {
    if (!el || el.closest('input,textarea,select,script,style,output,[contenteditable]')) return null;
    const hit = document.caretPositionFromPoint?.(x, y)?.offsetNode || document.caretRangeFromPoint?.(x, y)?.startContainer;
    const isText = n => n instanceof Text && n.data.trim();
    const text = isText(hit) && el.contains(hit) ? hit : [...el.childNodes].find(isText);
    if (!text) return null;
    const owner = text.parentElement;
    const path = [];
    for (let node = owner; node !== document.body; node = node.parentElement) {
      path.unshift(Array.prototype.indexOf.call(node.parentElement.children, node));
    }
    return {path, tag:owner.localName, id:owner.id, index:[...owner.childNodes].indexOf(text), value:text.data.trim()};
  }
  window.addEventListener('pointerover', e => { if (mode) highlight(elementAt(e.target)) }, true);
  window.addEventListener('pointerout', e => { if (mode && !e.relatedTarget) highlight(null) }, true);
  function intercept(e) {
    if (!mode) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== 'click') return;
    const el = elementAt(e.target);
    if (mode === 'text') return send('edit-text', locateText(el, e.clientX, e.clientY));
    if (!el) return;
    const labels = {h1:'标题',h2:'标题',h3:'标题',p:'段落',a:'链接',button:'按钮',img:'图片',input:'输入框',svg:'图标',span:'文字',div:'区块',section:'区块',nav:'导航',header:'页头',footer:'页脚'};
    const caption = el.getAttribute('aria-label') || el.getAttribute('alt') ||
      (el.closest('input,textarea,select,[contenteditable]') ? '' : el.innerText);
    const label = Object.hasOwn(labels,el.localName) ? labels[el.localName] : el.localName;
    send('select', {label, text:(caption || '').trim().replace(/\s+/g,' ').slice(0,80), selector:selector(el)});
  }
  for (const name of ['pointerdown','pointerup','mousedown','mouseup','click','dblclick','auxclick','dragstart','submit']) {
    window.addEventListener(name, intercept, true);
  }
`

export function isDesignTarget(data: unknown): data is DesignTarget {
  if (!data || typeof data !== 'object') return false
  const { label, text, selector } = data as Partial<DesignTarget>
  return (
    typeof label === 'string' &&
    label.length <= 80 &&
    typeof text === 'string' &&
    text.length <= 80 &&
    typeof selector === 'string' &&
    selector.length > 0 &&
    selector.length <= 2048
  )
}

export type TextEdit = {
  text: string
  apply: (replacement: string) => string
}

function elements(node: Tree.ParentNode) {
  return node.childNodes.filter((child): child is Tree.Element => 'tagName' in child)
}

const excluded = new Set([
  'script',
  'style',
  'title',
  'template',
  'noscript',
  'iframe',
  'textarea',
  'input',
  'select',
  'option',
  'output',
  'plaintext',
  'xmp',
  'noembed',
  'noframes',
])

// A frame can only propose a location. Resolve it in the original source and
// require a matching text node before showing a parent-owned confirmation.
export async function editableText(html: string, data: unknown): Promise<TextEdit | undefined> {
  if (!data || typeof data !== 'object') return
  const { path, tag, id, index, value } = data as Record<string, unknown>
  if (
    !Array.isArray(path) ||
    !path.length ||
    !path.every(Number.isSafeInteger) ||
    typeof index !== 'number' ||
    !Number.isSafeInteger(index) ||
    typeof value !== 'string' ||
    !value.trim()
  )
    return

  const { parse } = await import('parse5')
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const root = elements(doc).find((el) => el.tagName === 'html')
  if (!root) return
  let element = elements(root).find((el) => el.tagName === 'body')
  if (!element) return
  for (const position of path) {
    element = elements(element)[position]
    if (
      !element ||
      element.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      excluded.has(element.tagName) ||
      element.attrs.some((attr) => attr.name === 'contenteditable')
    )
      return
  }
  if (element.tagName !== tag || (element.attrs.find((attr) => attr.name === 'id')?.value ?? '') !== id)
    return
  const node = element.childNodes[index]
  if (!node || !('value' in node) || node.value.trim() !== value || !node.sourceCodeLocation) return
  const ranges = [node.sourceCodeLocation]

  // Some apps read an initially identical heading from document.title on load.
  if (tag === 'h1' && element.childNodes.length === 1) {
    const head = elements(root).find((el) => el.tagName === 'head')
    const title = head && elements(head).find((el) => el.tagName === 'title')
    const caption = title?.childNodes[0]
    if (caption && 'value' in caption && caption.value.trim() === value && caption.sourceCodeLocation)
      ranges.push(caption.sourceCodeLocation)
  }
  // Reject non-contiguous text from malformed markup rather than splicing across tags.
  if (ranges.some(({ startOffset, endOffset }) => html.slice(startOffset, endOffset).includes('<'))) return
  return {
    text: node.value.trim(),
    apply(replacement) {
      const safe = replacement.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      let result = html
      for (const { startOffset, endOffset } of ranges) {
        const raw = html.slice(startOffset, endOffset)
        const start = startOffset + raw.length - raw.trimStart().length
        const end = startOffset + raw.trimEnd().length
        result = result.slice(0, start) + safe + result.slice(end)
      }
      return result
    },
  }
}
