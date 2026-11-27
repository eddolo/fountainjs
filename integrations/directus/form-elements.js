import { isSafeLinkHref, isSafeURL } from '../../src/core/url';
import { isHTMLCommentData } from '../../src/core/html-comment';

const controls = 'button,input,select,textarea';
export const formSourceSelector = 'form,' + controls;
const blockControlSources = new WeakMap();
const inlineContainers = 'a,abbr,b,bdi,bdo,cite,code,del,dfn,em,i,ins,kbd,label,mark,q,s,samp,small,span,strong,sub,sup,time,u,var';
const textContainers = 'p,h1,h2,h3,h4,h5,h6,pre,figcaption,caption,li';
const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const formBlockName = 'directus_form';
const formInlineName = 'directus_form_control';
const labelMarkName = 'directus_form_label';
const globalNames = new Set(['class', 'dir', 'hidden', 'id', 'lang', 'role', 'tabindex', 'title']);
const normalTags = new Set((inlineContainers + ',article,aside,blockquote,br,caption,dd,details,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,img,li,main,nav,ol,p,pre,section,summary,table,tbody,td,tfoot,th,thead,tr,ul,wbr').split(','));
const formNames = {
  form: new Set(['accept-charset', 'action', 'autocomplete', 'enctype', 'method', 'name', 'novalidate', 'rel', 'target']),
  button: new Set(['disabled', 'form', 'formaction', 'formenctype', 'formmethod', 'formnovalidate', 'formtarget', 'name', 'type', 'value']),
  input: new Set(['accept', 'alt', 'autocapitalize', 'autocomplete', 'capture', 'checked', 'disabled', 'enterkeyhint', 'form', 'formaction', 'formenctype', 'formmethod', 'formnovalidate', 'formtarget', 'height', 'inputmode', 'list', 'max', 'maxlength', 'min', 'minlength', 'multiple', 'name', 'pattern', 'placeholder', 'readonly', 'required', 'size', 'src', 'step', 'type', 'value', 'width']),
  select: new Set(['autocomplete', 'disabled', 'form', 'multiple', 'name', 'required', 'size']),
  textarea: new Set(['autocapitalize', 'autocomplete', 'cols', 'dirname', 'disabled', 'enterkeyhint', 'form', 'inputmode', 'maxlength', 'minlength', 'name', 'placeholder', 'readonly', 'required', 'rows', 'wrap']),
  option: new Set(['disabled', 'label', 'selected', 'value']),
  optgroup: new Set(['disabled', 'label']),
  fieldset: new Set(['disabled', 'form', 'name']),
  output: new Set(['for', 'form', 'name']),
  meter: new Set(['min', 'max', 'low', 'high', 'optimum', 'value']),
  progress: new Set(['max', 'value']),
  label: new Set(['for', 'form']),
  legend: new Set(),
  datalist: new Set(),
  a: new Set(['href', 'rel', 'target']),
  img: new Set(['alt', 'height', 'loading', 'src', 'width']),
  th: new Set(['abbr', 'colspan', 'headers', 'rowspan', 'scope']),
  td: new Set(['colspan', 'headers', 'rowspan']),
};
const allowedMetadata = name => globalNames.has(name)
  || /^(?:aria-[a-z][a-z0-9-]*|data-(?!(?:fountain|directus|pm)(?:-|$))[a-z][a-z0-9-]*)$/.test(name);

function safeAttribute(tag, name, value, protocols) {
  if (!allowedMetadata(name) && !formNames[tag]?.has(name)) return false;
  if (name === 'href') return isSafeLinkHref(value, protocols, true);
  if (name === 'src') return isSafeURL(value, { allowDataImage: tag === 'img' });
  if (name === 'action' || name === 'formaction') {
    return isSafeURL(value, { allowEmpty: true }) && !/^(?!https?:)[a-z][a-z\d+.-]*:/i.test(value.trim());
  }
  return true;
}

function validFormTree(root, protocols) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ALL);
  for (let node = walker.currentNode; node; node = walker.nextNode()) {
    if (node.nodeType === 3) continue;
    if (node.nodeType === 8 && isHTMLCommentData(node.data)) continue;
    const tag = node.localName;
    if (node.namespaceURI !== htmlNamespace || !(Object.hasOwn(formNames, tag) || normalTags.has(tag))) return false;
    for (const { name, value } of node.attributes) {
      if (!safeAttribute(tag, name, value, protocols)) return false;
    }
  }
  return true;
}

function isFormSource(source, inline, protocols) {
  if (typeof source !== 'string' || !source || source.length > 1_000_000 || typeof document === 'undefined') return false;
  // Parse inside a detached template. Neither import nor a model reopen mounts
  // controls, submits a form, or exposes its attributes in the editor DOM.
  const template = document.createElement('template');
  template.innerHTML = source;
  const element = template.content.firstElementChild;
  return template.content.childNodes.length === 1 && !!element
    && element.matches(inline ? controls : formSourceSelector)
    && validFormTree(element, protocols) && element.outerHTML === source;
}

function inlineContext(element) {
  if (element.parentElement?.matches(textContainers) || element.parentElement?.closest(inlineContainers)) return true;
  return Array.from(element.parentNode?.childNodes ?? []).some(sibling => sibling !== element
    && (sibling.nodeType === 3 ? sibling.textContent.trim()
      : sibling.nodeType === 1 && sibling.matches(inlineContainers + ',br,' + controls)));
}

export function prepareFormElements(body) {
  for (const element of body.querySelectorAll(controls)) {
    if (element.parentElement?.closest(formSourceSelector) || inlineContext(element)) continue;
    const carrier = body.ownerDocument.createElement('div');
    carrier.setAttribute('data-directus-form-control', '');
    blockControlSources.set(carrier, element.outerHTML);
    element.replaceWith(carrier);
  }
}

function formNode(inline, protocols) {
  const source = html => html ? { source: html } : false;
  return {
    group: inline ? 'inline' : 'block', inline, atom: true, selectable: true,
    attrs: { source: { validate: value => isFormSource(value, inline, protocols) } },
    parseDOM: inline ? [{ tag: controls, getAttrs: element => source(element.outerHTML) }]
      : [{ tag: 'form', getAttrs: element => source(element.outerHTML) },
        { tag: 'div[data-directus-form-control]', getAttrs: element => source(blockControlSources.get(element)) }],
    toDOM: node => [inline ? 'span' : 'div',
      { class: 'fountain-directus-form', contenteditable: 'false' },
      /^<([a-z]+)/.exec(node.attrs.source)?.[1] === 'form' ? 'HTML form' : 'HTML form control'],
  };
}

export function formNodes(protocols) {
  return { [formBlockName]: formNode(false, protocols), [formInlineName]: formNode(true, protocols) };
}

const labelAttributes = attrs => Object.entries(attrs)
  .every(([name, value]) => (allowedMetadata(name) || formNames.label.has(name)) && typeof value === 'string');
export const formLabelMarks = { [labelMarkName]: {
  attrs: { html: { default: {}, validate: value => value !== null && typeof value === 'object'
    && !Array.isArray(value) && labelAttributes(value) } },
  parseDOM: [{ tag: 'label', getAttrs(element) {
    const html = Object.fromEntries(Array.from(element.attributes, ({ name, value }) => [name, value]));
    return labelAttributes(html) ? { html } : false;
  } }],
  toDOM: () => ['span', { class: 'fountain-directus-form-label' }, 0],
} };

export function isFormNode(node) {
  return node.type.name === formBlockName || node.type.name === formInlineName;
}

export function formSource(node) {
  return node.type.spec.attrs.source.validate(node.attrs.source) ? node.attrs.source : '';
}

export function renderFormLabel(mark, content) {
  if (!labelAttributes(mark.attrs.html)) return content;
  const label = document.createElement('label');
  for (const [name, value] of Object.entries(mark.attrs.html)) label.setAttribute(name, value);
  return label.outerHTML.slice(0, -8) + content + '</label>';
}

export function labelOf(node) {
  return node.marks.find(mark => mark.type.name === labelMarkName);
}
