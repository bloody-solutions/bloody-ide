import { Span } from './session.js';
import { element, hover, complete } from './popups.js';
import { keydown, enter, remove } from './commands.js';
import { highlightWeb } from './web-syntax.js';
import { togglePoint } from '../breakpoints.js';

function pt(node,offset) {
  const end = node.lastChild;
  if (end && offset === node.text?.length && offset && !node.folded) {
    const leaf = end.nodeType === 3 ? end : end.firstChild;
    if (leaf?.nodeType === 3) return [leaf,leaf.length];
  }
  const walker = document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (offset <= walker.currentNode.length) return [walker.currentNode,offset];
    offset -= walker.currentNode.length;
  }
  return [node,node.childNodes.length && node.textContent ? node.childNodes.length : 0];
}
function offsetIn(node,offset,row) {
  const range = document.createRange();
  range.setStart(row,0);
  range.setEnd(node,offset);
  return range.toString().length;
}
function rowOf(node) {
  return (node?.nodeType === 1 ? node : node?.parentElement)?.closest('.cm-line');
}

// The Blood compositor returns pairs of UTF-16 end offsets and class masks.
// Map them to static CSS class names. Project text never enters innerHTML.
const classes = [
  ...Array.from({length:16},(_,i) => 'tok'+i), 'pair', 'guide','cm-trailingSpace',
  'cm-lintRange-error','extra-caret','cm-selectionBackground','cm-searchMatch',
  'cm-searchMatch cm-searchMatch-selected','cm-selectionMatch'
];
const token = new Map(classes.slice(0,16).map((name,i) => [name,i]));
const masks = new Map([[0,'']]);
function className(mask) {
  let name = masks.get(mask);
  if (name == null) {
    const values = [];
    for (let bits=mask; bits; bits &= bits-1) values.push(classes[31-Math.clz32(bits & -bits)]);
    masks.set(mask,name=values.join(' '));
  }
  return name;
}
function equalRuns(a,b) {
  if (a?.length !== b.length) return false;
  for (let i=0;i<a.length;i++) if (a[i] !== b[i]) return false;
  return true;
}
function decorate(el,text,runs,folded,caret) {
  if (el.text === text && el.folded === folded && equalRuns(el.styles,runs)) return;
  const reuse = !!(el.text && text && !folded && !el.folded);
  el.text = text;
  el.styles = runs;
  el.folded = folded;
  if (reuse && runs.length === 2*el.childNodes.length) {
    let node = el.firstChild, start = 0;
    for (let i=0;i<runs.length;i+=2) {
      const cls = className(runs[i+1]);
      const value = text.slice(start,runs[i]);
      start = runs[i];
      if (cls ? node.className !== cls || node.firstChild?.nodeType !== 3 : node.nodeType !== 3) break;
      const leaf = cls ? node.firstChild : node;
      if (leaf.data !== value) {
        const p = caret?.[0] === leaf ? caret[1] : 0;
        const delta = value.length - leaf.length;
        if (p && delta > 0 && !/[\uD800-\uDFFF]/.test(value[p-1]) &&
            leaf.data.slice(0,p) === value.slice(0,p) && leaf.data.slice(p) === value.slice(p+delta)) {
          // A live DOM range moves with an insertion strictly before its
          // boundary. Include the preceding character, then remove its old
          // copy just after the new caret. sync() still verifies both ends.
          leaf.insertData(p-1,value.slice(p-1,p+delta));
          leaf.deleteData(p+delta,1);
        } else if (p && delta < 0 && p+delta >= 0 &&
            leaf.data.slice(0,p+delta) + leaf.data.slice(p) === value) {
          leaf.deleteData(p+delta,-delta);
        } else if (value.startsWith(leaf.data)) leaf.appendData(value.slice(leaf.length));
        else if (leaf.data.startsWith(value)) leaf.deleteData(value.length,leaf.length-value.length);
        else leaf.data = value;
      }
      node = node.nextSibling;
    }
    if (!node) return;
  }
  const fragment = document.createDocumentFragment();
  let start = 0;
  for (let i=0;i<runs.length;i+=2) {
    const cls = className(runs[i+1]);
    const value = text.slice(start,runs[i]);
    start = runs[i];
    if (cls) element(fragment,cls,'span',value);
    else fragment.append(value);
  }
  if (folded) element(fragment,'cm-foldPlaceholder','span','…').contentEditable = 'false';
  if (!text) element(fragment,'','br');
  el.replaceChildren(fragment);
}

export class EditorView {
  static scrollIntoView(pos) { return {scroll:{pos}}; }
  constructor({state,parent,replay}) {
    this.state = state;
    this.historyAction = replay;
    this.dom = element(parent,'cm-editor');
    this.dom.dataset.engine = 'blood';
    this.scrollDOM = element(this.dom,'cm-scroller');
    this.gutters = element(this.scrollDOM,'cm-gutters');
    this.gutters.setAttribute('aria-hidden','true');
    this.numbers = element(this.gutters,'cm-gutter cm-lineNumbers');
    this.errors = element(this.gutters,'cm-gutter cm-lintGutter');
    this.folding = element(this.gutters,'cm-gutter cm-foldGutter');
    const content = this.contentDOM = element(this.scrollDOM,'cm-content');
    content.contentEditable = state.readOnly ? 'false' : 'true';
    content.tabIndex = 0;
    content.spellcheck = false;
    content.setAttribute('autocorrect','off');
    content.setAttribute('autocapitalize','off');
    content.setAttribute('role','textbox');
    content.setAttribute('aria-multiline','true');
    content.setAttribute('aria-readonly',String(state.readOnly));
    content.setAttribute('aria-label',state.readOnly ? 'Source reference' : 'Source editor');
    this.stops = [];
    this.rows = new Map();
    this.abort = new AbortController();
    const on = (el,key,fn) => el.addEventListener(key,fn,{signal:this.abort.signal});
    on(content,'focus',() => { this.dom.classList.add('cm-focused'); this.sync(); });
    on(content,'blur',() => {
      this.dom.classList.remove('cm-focused');
      content.classList.remove('go-mod');
      if (this.menu) this.hidePopups();
    });
    on(content,'keydown',e => keydown(this,e));
    on(content,'keyup',e => { if (!e.ctrlKey && !e.metaKey) content.classList.remove('go-mod'); });
    on(content,'beforeinput',e => this.input(e));
    on(content,'compositionstart',() => { this.composing = true; this.hidePopups(); });
    on(content,'compositionend',e => {
      this.composing = false;
      for (const row of this.rows.values()) row.text = null;
      if (e.data) this.insert(e.data,'composition');
      this.draw(true);
    });
    on(content,'paste',e => {
      e.preventDefault();
      if (!state.readOnly && e.clipboardData) this.insert(e.clipboardData.getData('text/plain'),'paste');
    });
    on(content,'drop',e => {
      if (!e.dataTransfer.types.includes('text/plain')) return;
      e.preventDefault();
      if (state.readOnly) return;
      this.select(this.posAtCoords({x:e.clientX,y:e.clientY}));
      this.insert(e.dataTransfer.getData('text/plain'),'drop');
    });
    for (const key of ['cut','copy']) on(content,key,e => {
      const {selection,doc} = this.state;
      if (!e.clipboardData || selection.ranges.every(r=>r.empty)) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain',selection.ranges.map(r=>doc.sliceString(r.from,r.to)).join('\n'));
      if (key === 'cut' && !state.readOnly) this.insert('','cut');
    });
    on(document,'selectionchange',()=>this.readSelection());
    on(content,'mouseup',()=>this.readSelection());
    on(content,'mousedown',e => {
      if (e.button !== 0) return;
      this.clippedSelection = false;
      const row = rowOf(e.target);
      if (e.target.closest('.cm-foldPlaceholder')) {
        e.preventDefault();
        this.toggleFold(row.start);
        return;
      }
      if (!row) return;
      const pos = this.posAtCoords({x:e.clientX,y:e.clientY});
      if (e.ctrlKey || e.metaKey) {
        const action = this.state.help?.link?.(this,pos);
        if (action) { e.preventDefault(); queueMicrotask(action.run); return; }
      }
      if (e.altKey) {
        e.preventDefault();
        if (this.state.selection.ranges.some(r => r.from <= pos && pos <= r.to)) return;
        this.focus();
        this.dispatch({selection:{ranges:[...this.state.selection.ranges,new Span(pos)].sort((a,b)=>a.from-b.from)}});
        return;
      }
      this.hidePopups();
      this.stops = [];
    });
    on(content,'mousemove',e => {
      if (e.buttons) return;
      content.classList.toggle('go-mod',e.ctrlKey||e.metaKey);
      // Fractional browser zoom can round a real pointer move to zero.
      // Ignore only a repeat at the same client coordinates.
      if (!e.movementX && !e.movementY && e.clientX === this.hoverX && e.clientY === this.hoverY) return;
      this.hoverX = e.clientX;
      this.hoverY = e.clientY;
      this.state.help?.moved?.();
      clearTimeout(this.hoverTimer);
      if (this.menu) return;
      const x = e.clientX, y = e.clientY;
      // Short dwell for a first look, then follow neighbouring symbols.
      // Don't postpone indefinitely on slow pointer drift within one token.
      const now = performance.now();
      this.hoverStart ??= now;
      const delay = this.tip || e.ctrlKey || e.metaKey ? 24 : 70;
      this.hoverTimer = setTimeout(()=>{
        this.hoverStart = undefined;
        if (this.menu || !this.dom.isConnected) return;
        const pos = this.posAtCoords({x,y});
        const tip = this.tip;
        if (tip && pos >= tip.from && pos <= tip.to) return;
        this.showHover(pos);
      }, Math.min(delay, Math.max(0, 2 * delay - (now - this.hoverStart))));
    });
    on(content,'mouseleave',() => {
      this.hoverX = this.hoverY = this.hoverStart = undefined;
      clearTimeout(this.hoverTimer);
      this.hoverTimer = setTimeout(()=>{if (!this.menu) this.hidePopups();},130);
    });
    on(this.scrollDOM,'scroll',() => {
      if (this.menu || this.tip) this.hidePopups();
      if (this.virtual) this.draw(false);
      this.state.onUpdate({view:this,state:this.state,startState:this.state,viewportChanged:true});
    });
    on(this.gutters,'mousedown',e => {
      const cell = e.target.closest('.cm-gutterElement');
      if (e.button || !cell) return;
      e.preventDefault();
      if (this.numbers.contains(cell)) togglePoint(this,cell.start);
      if (this.folding.contains(cell)) this.toggleFold(cell.start);
      if (this.errors.contains(cell) && cell.issue) this.showHover(cell.issue.from);
    });
    this.observer = new ResizeObserver(()=>this.requestMeasure());
    this.observer.observe(this.scrollDOM);
    this.requestMeasure();
  }
  get hasFocus() { return document.activeElement === this.contentDOM; }
  focus() { this.contentDOM.focus({preventScroll:true}); this.sync(); }
  destroy() { this.hidePopups(); this.abort.abort(); this.observer.disconnect(); this.dom.remove(); }
  hidePopups() {
    this.hoverStart = undefined;
    clearTimeout(this.hoverTimer);
    clearTimeout(this.completionTimer);
    this.completionTimer = 0;
    this.tip?.root.remove();
    this.menu?.root.remove();
    this.tip = this.menu = null;
  }
  showHover(pos) { return hover(this,pos); }
  replay(dir) { return this.historyAction?.(this,dir); }
  dispatch(spec,extra) { this.update([this.state.update(extra ? {...spec,...extra} : spec)]); }
  update(transactions) {
    for (const tr of transactions) {
      const changed = tr.docChanged || !tr.startState.selection.eq(tr.state.selection);
      if (changed) this.hidePopups();
      this.state = tr.state;
      if (tr.docChanged) {
        if (tr.userEvent === 'type' || tr.userEvent === 'backspace')
          this.stops = this.stops.map(r => ({anchor:tr.changes.mapPos(r.anchor,1),head:tr.changes.mapPos(r.head,1)}));
        else this.stops = [];
      }
      const {selection} = this.state;
      const center = tr.scroll?.pos;
      // Draw the target first. The old DOM's scrollHeight may be much smaller
      // than the new document after a paste, undo or project-wide edit.
      if (tr.scroll && this.state.folds.size) {
        const target = center ?? selection.main.head;
        for (const start of this.state.folds) {
          const fold = this.state.structure?.folds.get(start);
          if (fold && target > fold.from && target <= fold.to) this.state.folds.delete(start);
        }
      }
      this.draw(true,tr);
      this.state.onUpdate({...tr,view:this});
      this.sync();
      if (tr.scroll && this.dom.isConnected) this.reveal(center);
      if (tr.docChanged && tr.userEvent === 'type') {
        this.completionTimer = setTimeout(()=> {
          this.completionTimer = 0;
          if (this.hasFocus) complete(this,false);
        },75);
      }
      this.tip?.update?.();
    }
  }
  requestMeasure() {
    if (!this.dom.isConnected) return;
    const style = getComputedStyle(this.contentDOM);
    this.lineHeight = parseFloat(style.lineHeight) || 24;
    this.height = this.scrollDOM.clientHeight;
    this.dom.style.setProperty('--row-height',this.lineHeight+'px');
    this.contentDOM.style.tabSize = this.state.prefs.indent;
    this.contentDOM.classList.toggle('bw-wrap',!!this.state.prefs.wrap);
    this.numbers.hidden = !this.state.prefs.lines;
    this.errors.hidden = this.folding.hidden = !this.state.analysis && !this.state.web;
    this.draw(true);
  }
  select(anchor,head=anchor) { this.dispatch({selection:{anchor,head},scrollIntoView:true}); }
  replace(from,to,insert,userEvent,anchor=from+insert.length,head=anchor) {
    if (this.state.readOnly) return;
    if (from === to && !insert) return;
    this.dispatch({changes:{from,to,insert},selection:{anchor,head},userEvent,scrollIntoView:true});
  }
  insert(text,event) {
    if (this.state.readOnly) return;
    const {selection,doc} = this.state;
    const {from,to} = selection.main;
    const insert = this.state.toText(text);
    if (selection.ranges.length > 1) {
      const spec = this.state.changeByRange(r=>({changes:{from:r.from,to:r.to,insert},range:new Span(r.from+insert.length)}));
      this.dispatch({...spec,userEvent:event,scrollIntoView:true});
      return;
    }
    if (event === 'type' && insert.length === 1) {
      const pair = doc.buffer.wasm.doc_pair_action(insert.charCodeAt(0),
        doc.source.charCodeAt(from-1), doc.source.charCodeAt(from), from !== to);
      if (pair < 0) return this.select(from+1);
      if (pair > 0)
        return this.replace(from,to,insert+doc.sliceString(from,to)+String.fromCharCode(pair),'pair',from+1,to+1);
    }
    this.replace(from,to,insert,event);
  }
  input(e) {
    if (e.isComposing || this.composing || !e.cancelable) return;
    e.preventDefault();
    if (this.state.readOnly) return;
    switch(e.inputType) {
      case 'insertText': case 'insertReplacementText':
        if (e.data) this.insert(e.data,'type');
        break;
      case 'insertParagraph': case 'insertLineBreak': enter(this); break;
      case 'historyUndo': this.replay('undo'); break;
      case 'historyRedo': this.replay('redo'); break;
      case 'deleteContentBackward': case 'deleteWordBackward': remove(this,-1,e.inputType.includes('Word')); break;
      case 'deleteContentForward': case 'deleteWordForward': remove(this,1,e.inputType.includes('Word')); break;
    }
  }
  readSelection() {
    if (!this.hasFocus || this.composing || this.syncing || this.clippedSelection) return;
    const s = getSelection();
    const caret = this.syncedCaret;
    if (caret && s.isCollapsed && s.anchorNode === caret[0] && s.anchorOffset === caret[1]) return;
    const a = rowOf(s.anchorNode), b = rowOf(s.focusNode);
    if (!a || !b || !this.contentDOM.contains(a) || !this.contentDOM.contains(b)) return;
    const anchor = a.start+offsetIn(s.anchorNode,s.anchorOffset,a);
    const head = b.start+offsetIn(s.focusNode,s.focusOffset,b);
    const prev = this.state.selection.main;
    if (anchor !== prev.anchor || head !== prev.head) this.dispatch({selection:{anchor,head}});
  }
  point(pos) {
    const line = this.state.doc.lineAt(pos);
    const el = this.rows.get(line.number);
    return el ? pt(el,pos-line.from) : null;
  }
  sync() {
    if (!this.hasFocus || this.composing) return;
    const {anchor,head} = this.state.selection.main;
    let a = this.point(anchor), b = anchor === head ? a : this.point(head);
    const s = getSelection();
    // Chromium can send delayed selectionchange events when it recycles a
    // visible line. Mirror just the visible extent and retain the whole
    // selection in Blood until the next real pointer or keyboard action.
    this.clippedSelection = !a || !b;
    if (this.clippedSelection) {
      if (!this.rows.size) return;
      const first = this.rows.values().next().value;
      const last = this.contentDOM.lastElementChild;
      const clamp = pos => pos <= first.start ? pt(first,0) : pt(last,last.text.length);
      a ??= clamp(anchor);
      b ??= clamp(head);
    }
    this.syncedCaret = anchor === head ? a : null;
    if (s.anchorNode === a[0] && s.anchorOffset === a[1] && s.focusNode === b[0] && s.focusOffset === b[1]) return;
    this.syncing = true;
    try {
      if (anchor === head) s.collapse(...a);
      else s.setBaseAndExtent(...a,...b);
    } finally { this.syncing = false; }
  }
  coordsAtPos(pos) {
    const at = pos === this.state.selection.main.head && this.syncedCaret &&
      this.hasFocus && !this.clippedSelection && this.syncedCaret[0].isConnected
      ? this.syncedCaret : this.point(pos);
    if (!at) return null;
    const range = new Range();
    range.setStart(...at);
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    return rect.height ? rect : this.rows.get(this.state.doc.lineAt(pos).number).getBoundingClientRect();
  }
  posAtCoords({x,y}) {
    const at = document.caretPositionFromPoint?.(x,y);
    const fallback = !at && document.caretRangeFromPoint?.(x,y);
    const node = at?.offsetNode ?? fallback?.startContainer;
    const row = rowOf(node);
    if (row && this.contentDOM.contains(row))
      return row.start + Math.min(row.text.length,offsetIn(node,at?.offset ?? fallback.startOffset,row));
    const el = document.elementFromPoint(x,y)?.closest('.cm-line');
    return el?.start ?? this.state.selection.main.head;
  }
  reveal(pos) {
    const scroll = this.scrollDOM;
    const rect = this.coordsAtPos(pos ?? this.state.selection.main.head);
    if (!rect) return;
    const bounds = scroll.getBoundingClientRect();
    if (pos != null) scroll.scrollTop += rect.top - bounds.top - (bounds.height-rect.height)/2;
    else if (rect.top < bounds.top) scroll.scrollTop += rect.top-bounds.top-6;
    else if (rect.bottom > bounds.bottom) scroll.scrollTop += rect.bottom-bounds.bottom+6;
    if (rect.right > bounds.right-8) scroll.scrollLeft += rect.right-bounds.right+12;
    if (rect.left < bounds.left+this.gutters.offsetWidth+4)
      scroll.scrollLeft += rect.left-bounds.left-this.gutters.offsetWidth-8;
  }
  toggleFold(at) {
    const {folds,structure} = this.state;
    if (!structure?.folds.has(at)) return;
    if (folds.has(at)) folds.delete(at); else folds.add(at);
    this.draw(true);
  }
  draw(force,tr) {
    if (this.composing) return;
    const {doc,selection,analysis,issues,points,paused,prefs,folds} = this.state;
    const {head} = selection.main;
    const scroll = this.scrollDOM;
    const height = Math.ceil(this.height/this.lineHeight)+1;
    const target = tr?.scroll ? doc.lineAt(tr.scroll.pos ?? head).number : 0;
    const span = doc.buffer.wasm.doc_window(doc.lines, Math.max(0,Math.floor(scroll.scrollTop/this.lineHeight)),
      height,Number(!!prefs.wrap || !!folds.size), target, tr?.scroll?.pos != null);
    const first = Number(span>>32n)+1, end = Number(span & 0xffffffffn);
    this.virtual = first !== 1 || end !== doc.lines;
    const firstDraw = this.windowStart !== first || this.windowEnd !== end;
    if (!force && !firstDraw) return;
    this.windowStart = first;
    this.windowEnd = end;
    const content = this.contentDOM;
    const topPad = (first-1)*this.lineHeight;
    if (this.topPad !== topPad) {
      this.topPad = topPad;
      content.style.paddingTop = this.gutters.style.paddingTop = (topPad+(this.state.readOnly ? 10 : 13))+'px';
    }
    const bottomPad = (doc.lines-end)*this.lineHeight;
    if (this.bottomPad !== bottomPad) {
      this.bottomPad = bottomPad;
      content.style.paddingBottom = (bottomPad + 55)+'px';
    }
    const structure = this.state.structure;
    const paired = structure?.pairs;
    const match = paired?.has(head) ? head : head-1;
    const other = paired?.get(match);
    const foldedSpans = [];
    for (const start of folds) {
      const fold = structure?.folds.get(start);
      if (fold) foldedSpans.push(start,fold.to);
    }
    const previous = tr?.startState;
    const caret = (tr?.userEvent === 'type' || tr?.userEvent === 'backspace') &&
      selection.main.empty && previous.selection.main.empty && previous.selection.ranges.length === 1 &&
      this.hasFocus && !this.clippedSelection && this.syncedCaret;
    const changed = doc !== previous?.doc && analysis?.changed;
    const only = !firstDraw && this.rows.size === end-first+1 && !this.search && !this.highlighted && selection.ranges.length === 1 &&
      previous && issues === previous.issues && points === previous.points && previous.paused === paused &&
      !folds.size && !previous.folds.size && (doc === previous.doc || (changed && doc.lines === previous.doc.lines));
    // Row flags and offsets follow the compact layout.blood frame format.
    const plan = doc.buffer.frame(first,end,[only ? 1 : 0, paused, this.active, this.partner,
      other == null ? 0 : other+1, changed ? changed.from : doc.length+1, changed ? changed.end : 0],
      points || [],issues,foldedSpans);
    const active = this.active = plan[2], clipped = plan[3] & 2;
    this.partner = plan[4];
    this.highlighted = !!(plan[3] || this.search || selection.ranges.length > 1);
    let hit = this.search?.locate(plan[5]);
    const rows = only ? this.rows : new Map();
    // Layer numbers follow the CSS class table and paint.blood.
    const marks = [];
    const add = (a,b,cls) => marks.push(a,b,token.get(cls));
    const colour = (a,b,style) => add(a,b,style.spec.class);
    const syntax = analysis || this.state.pack?.(doc,plan[5],plan[(end-first)*4+6]);
    for (let n=first, i=5; n<=end; n++, i+=4) {
      const start = plan[i], stop = plan[i+1], flags = plan[i+2];
      if (flags & 16) continue;
      let el = this.rows.get(n);
      if (!el) {
        el = element(null,'cm-line');
        el.no = element(null,'cm-gutterElement','div',String(n));
        el.err = element(null,'cm-gutterElement');
        el.fold = element(null,'cm-gutterElement');
      }
      if (!only) rows.set(n,el);
      if (el.start !== start) el.start = el.no.start = el.err.start = el.fold.start = start;
      if ((flags & 32) && el.text != null) continue;
      if (el.flags !== (flags & 7)) {
        el.flags = flags & 7;
        el.classList.toggle('cm-activeLine',!!(flags & 1));
        el.no.classList.toggle('cm-activeLineGutter',!!(flags & 1));
        el.classList.toggle('paused-line',!!(flags & 2));
        el.no.classList.toggle('breakpoint',!!(flags & 4));
      }
      const foldable = structure?.folds.has(start);
      const folded = !!(flags & 8);
      if (!!el.fold.firstChild !== !!foldable) {
        el.fold.replaceChildren();
        if (foldable) element(el.fold,'triangle','span');
      }
      if (foldable) {
        el.fold.firstChild.classList.toggle('folded',folded);
        el.fold.firstChild.title = folded ? 'Unfold' : 'Fold';
      }
      const issue = issues[plan[i+3]-1];
      if (el.err.issue !== issue) {
        el.err.issue = issue;
        el.err.replaceChildren();
        if (issue) element(el.err,'cm-lint-marker-error','span').title = issue.message;
      }
      marks.length = 0;
      if (syntax) syntax.marks.between(start,stop,colour);
      else if (this.state.web) highlightWeb(this.state,start,stop,add);
      if (other != null) marks.push(match,match+1,16,other,other+1,16);
      for (const d of issues) marks.push(d.from,d.to,19);
      if (selection.ranges.length > 1 || clipped) for (const s of selection.ranges) {
        if (s !== selection.main || clipped) marks.push(s.from,s.to,21);
      }
      while (hit && hit.from < stop) {
        marks.push(hit.from,hit.to,22);
        if (hit.to > stop) break;
        hit = this.search.locate(hit.to);
      }
      const runs = doc.buffer.paint(start,stop,marks,!!(plan[3]&1) && !this.search);
      decorate(el,doc.source.slice(start,stop),runs,folded,n === active && caret);
    }
    if (!only) for (const [n,row] of this.rows) if (!rows.has(n)) {
      row.remove(); row.no.remove(); row.err.remove(); row.fold.remove();
    }
    if (firstDraw || this.rows.size !== rows.size || folds.size || !tr) {
      let i = 0;
      for (const row of rows.values()) {
        const insert = (root,node) => {
          if (root.children[i] !== node) root.insertBefore(node,root.children[i] || null);
        };
        insert(content,row);
        insert(this.numbers,row.no);
        insert(this.errors,row.err);
        insert(this.folding,row.fold);
        i++;
      }
    }
    this.rows = rows;
    if (prefs.wrap || this.wrapped) {
      const heights = prefs.wrap ? [...rows.values()].map(row=>row.getBoundingClientRect().height) : [];
      let i = 0;
      for (const el of rows.values()) {
        const size = prefs.wrap ? heights[i++]+'px' : '';
        el.no.style.height = el.err.style.height = el.fold.style.height = size;
      }
      this.wrapped = prefs.wrap;
    }
    if (!tr) this.sync();
  }
}
