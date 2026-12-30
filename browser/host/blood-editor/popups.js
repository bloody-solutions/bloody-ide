import { rankOptions } from './document.js';

import { draw } from '../blood-ui/bridge.js';

export function editorPanel(name,...fields) {
  const template = document.createElement('template');
  template.innerHTML = draw(name,...fields);
  return template.content.firstElementChild;
}

// Bind the editor's typed completion and documentation objects to native DOM.
export function element(parent,cls,tag='div',text) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text != null) node.textContent = text;
  parent?.append(node);
  return node;
}

export const snippetCompletion = (text,item) => ({...item,apply:snippet(text)});
export function snippet(template) {
  return (view, choice, from, to) => {
    const {inserted, stops} = view.state.doc.buffer.snippet(template, from, view.state.prefs.indent);
    view.dispatch({changes:{from,to,insert:inserted},selection:stops.shift() || {anchor:from+inserted.length},
      scrollIntoView:true,userEvent:'input.complete'});
    view.stops = stops;
  };
}

function position(node,rect,above) {
  const parent = node.parentElement.getBoundingClientRect();
  const width = node.offsetWidth, height = node.offsetHeight;
  const up = above ? rect.top >= height + 5 : rect.bottom+height > innerHeight && rect.top >= height;
  node.style.left = Math.max(4,Math.min(rect.left,innerWidth-width-6))-parent.left + 'px';
  node.style.top = Math.max(3,Math.min(up ? rect.top-height : rect.bottom,innerHeight-height-4))-parent.top+'px';
}

export function hover(view,pos) {
  view.hidePopups();
  if (document.querySelector('#pop:not([hidden])')) return;
  const issue = view.state.issues.find(d => d.from <= pos && pos <= d.to);
  const hit = view.state.help?.hover?.(view,pos);
  if (!hit && !issue) return;
  const rect = view.coordsAtPos(hit?.pos ?? pos);
  if (!rect) return;
  const root = editorPanel('hoverPanel',!!issue,issue?.message,issue?.source,
    issue?.actions?.map(action => action.name) || []);
  root.onmouseenter = () => clearTimeout(view.hoverTimer);
  root.onmouseleave = () => view.hidePopups();
  const card = hit?.create();
  if (card) root.prepend(card.dom);
  if (issue) {
    const buttons = root.querySelectorAll('.cm-diagnosticAction');
    for (const [i,action] of (issue.actions || []).entries()) {
      const button = buttons[i];
      button.onmousedown = e => e.preventDefault();
      button.onclick = () => {
        view.hidePopups();
        action.apply(view,issue.from,issue.to);
      };
    }
  }
  // A diagnostic can cover only part of a name. Keep its exact hit test.
  const reuse = hit && !issue && !view.state.issues.some(d => d.from <= hit.to && hit.pos <= d.to);
  view.tip = {root,update:card?.update,from:reuse ? hit.pos : pos,to:reuse ? hit.to ?? pos : pos};
  view.dom.append(root);
  position(root,rect,true);
  return true;
}

export function complete(view, explicit) {
  view.hidePopups();
  const {state} = view, pos = state.selection.main.head;
  if (!state.help?.complete || !state.selection.main.empty || state.readOnly) return;
  const before = state.sliceDoc(Math.max(0,pos-512),pos);
  const result = state.help.complete({state,pos,explicit,matchBefore(pattern) {
    const match = new RegExp('(?:'+pattern.source+')$',pattern.flags).exec(before);
    if (match) return {from:pos-match[0].length,to:pos,text:match[0]};
  }});
  if (!result) return;
  const {from,to = pos} = result;
  const word = result.filter === false ? '' : state.sliceDoc(from,pos);
  const options = rankOptions(result.options, word, !!explicit);
  if (!options.length) return;
  const rect = view.coordsAtPos(from);
  if (!rect) return;
  const root = editorPanel('completionPanel');
  view.dom.append(root);
  root.onmousedown = e => e.preventDefault();
  const [ul,info] = root.children;
  let index = -1, start = -1;
  const cards = new Map();
  function show(next, pointer = false) {
    if (next === index) return;
    index = (next+options.length)%options.length;
    const base = Math.floor(index/45)*45;
    if (base !== start) {
      start = base;
      const page = options.slice(start,start+45);
      ul.innerHTML = draw('completionRows', page.flatMap(item =>
        [item.type,item.displayLabel || item.label,item.detail]));
      for (let i=start; i<start+page.length; i++) {
        const row = ul.children[i-start];
        row.onpointermove = () => { if (index !== i) show(i,true); };
        row.onclick = () => accept(i);
      }
    }
    ul.querySelector('[aria-selected]')?.removeAttribute('aria-selected');
    const row = ul.children[index-start];
    row.setAttribute('aria-selected','true');
    if (!cards.has(index)) {
      if (cards.size >= 45) cards.clear();
      cards.set(index, options[index].info?.());
    }
    const doc = cards.get(index);
    info.hidden = !doc;
    info.replaceChildren(...(doc ? [doc] : []));
    if (!pointer && index) {
      const top = row.offsetTop, end = top+row.offsetHeight;
      if (top < ul.scrollTop) ul.scrollTop = top;
      else if (end > ul.scrollTop+ul.clientHeight) ul.scrollTop = end-ul.clientHeight;
    } else if (!index && !pointer) ul.scrollTop = 0;
    if (index === 0 && !view.menu) position(root,rect,false);
    if (!doc) return;
    const box = root.getBoundingClientRect();
    const right = innerWidth-box.right;
    info.style.left = right >= info.offsetWidth || right >= box.left ? '100%' : -info.offsetWidth+'px';
    info.style.top = Math.min(0,innerHeight-box.top-info.offsetHeight-6)+'px';
  }
  function accept(i = index) {
    const item = options[i];
    view.hidePopups();
    if (view.state.doc !== state.doc) return;
    if (typeof item.apply === 'function') item.apply(view,item,from,to);
    else view.replace(from,to,item.apply ?? item.label,'input.complete');
    view.focus();
    if (item.trigger) complete(view,true);
  }
  show(0);
  view.menu = {root,accept,move: delta => show(index+delta)};
}
