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

// Split only where token colours, diagnostics, selection or bracket markers
// change. Project text is always written via textContent, never parsed as HTML.
function decorate(el,line,parts,folded,caret) {
  const text = line.text;
  const signature = parts.join('|');
  if (el.text === text && el.styles === signature && el.folded === folded) return;
  // Keep the contenteditable text nodes, and with them the native caret,
  // while a token changes length. Rebuild only if its style boundaries
  // require a different DOM structure (including folds and composition).
  const reuse = !!(el.text && text && !folded && !el.folded);
  el.text = text;
  el.styles = signature;
  el.folded = folded;
  const runs = [];
  function write(a,b,cls) {
    if (a >= b) return;
    runs.push({cls, value:text.slice(a,b)});
  }
  let at = 0;
  if (parts.length) {
    const edges = [];
    for (let i=0;i<parts.length;i+=3) {
      edges.push([parts[i],1,parts[i+2]],[parts[i+1],-1,parts[i+2]]);
    }
    edges.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
    const classes = new Set();
    for (const [pos,action,name] of edges) {
      if (pos > at) write(at,pos,[...classes].join(' '));
      at = pos;
      if (action > 0) classes.add(name);
      else classes.delete(name);
    }
  }
  write(at,text.length,'');
  if (reuse && runs.length === el.childNodes.length) {
    let node = el.firstChild;
    for (const {cls,value} of runs) {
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
  for (const {cls,value} of runs) {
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
      const x = e.clientX, y = e.clientY;
      this.hoverTimer = setTimeout(()=>{
        if (this.menu || !this.dom.isConnected) return;
        const pos = this.posAtCoords({x,y});
        if (pos !== this.tip?.pos) this.showHover(pos);
      },175);
    });
    on(content,'mouseleave',() => {
      this.hoverX = this.hoverY = undefined;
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
    const {head,from,to} = selection.main;
    const active = doc.lineAt(head).number;
    const scroll = this.scrollDOM;
    const height = Math.ceil(this.height/this.lineHeight)+1;
    let top = Math.min(Math.max(0,doc.lines-height+1),Math.max(0,Math.floor(scroll.scrollTop/this.lineHeight)));
    if (tr?.scroll && !prefs.wrap && !folds.size) {
      const target = tr.scroll.pos == null ? active : doc.lineAt(tr.scroll.pos).number;
      if (tr.scroll.pos != null || target <= top || target >= top+height)
        top = Math.max(0,target-(height>>1));
    }
    const span = doc.buffer.wasm.doc_window(doc.lines,top,height,Number(!!prefs.wrap || !!folds.size));
    const first = Number(span>>32n)+1, end = Number(span & 0xffffffffn);
    this.virtual = first !== 1 || end !== doc.lines;
    if (!force && this.windowStart === first && this.windowEnd === end) return;
    const firstDraw = this.windowStart !== first || this.windowEnd !== end;
    this.windowStart = first;
    this.windowEnd = end;
    const content = this.contentDOM;
    const topPad = (first-1)*this.lineHeight;
    if (this.topPad !== topPad) {
      this.topPad = topPad;
      content.style.paddingTop = this.gutters.style.paddingTop = (topPad+(this.state.readOnly ? 10 : 13))+'px';
    }
    const bottomPad = Math.max(0,doc.lines-end)*this.lineHeight;
    if (this.bottomPad !== bottomPad) {
      this.bottomPad = bottomPad;
      content.style.paddingBottom = (bottomPad + 55)+'px';
    }
    const structure = this.state.structure;
    const paired = structure?.pairs;
    const match = paired?.has(head) ? head : head-1;
    const other = paired?.get(match);
    const marked = to-from >= 2 && to-from < 128 ? doc.source.slice(from,to) : '';
    const clipped = this.virtual && !selection.main.empty &&
      (from < doc.line(first).from || to > doc.line(end).to);
    let hit = this.search?.locate(doc.line(first).from);
    const numbers = [];
    const hidden = new Set();
    if (structure && folds.size) for (const start of folds) {
      const fold = structure.folds.get(start);
      if (!fold) continue;
      const a = doc.lineAt(start).number, b = doc.lineAt(fold.to).number;
      for (let n=a+1; n<=b; n++) hidden.add(n);
    }
    const issueAt = new Map();
    for (const issue of issues) {
      const n = doc.lineAt(Math.min(issue.from,doc.length)).number;
      if (!issueAt.has(n)) issueAt.set(n,issue);
    }
    const previous = tr?.startState;
    const caret = (tr?.userEvent === 'type' || tr?.userEvent === 'backspace') &&
      selection.main.empty && previous.selection.main.empty && previous.selection.ranges.length === 1 &&
      this.hasFocus && !this.clippedSelection && this.syncedCaret;
    const oldPair = this.prevPair;
    this.prevPair = other;
    const changed = analysis?.changed;
    const only = !firstDraw && !this.search && !marked && !this.highlighted &&
      previous && issues === previous.issues && points === previous.points && previous.paused === paused &&
      !folds.size && (doc === previous.doc || (changed && doc.lines === previous.doc.lines));
    this.highlighted = !!(marked || this.search || selection.ranges.length > 1);
    const rows = new Map();
    for (let n=first; n<=end; n++) {
      if (hidden.has(n)) continue;
      numbers.push(n);
      let el = this.rows.get(n);
      const old = el?.text != null;
      if (!el) {
        el = element(null,'cm-line');
        el.no = element(null,'cm-gutterElement','div',String(n));
        el.err = element(null,'cm-gutterElement');
        el.fold = element(null,'cm-gutterElement');
      }
      rows.set(n,el);
      if (only && old && n !== active && n !== this.active && oldPair == null && other == null) {
        if (doc === previous.doc || el.start + el.text.length < changed.from) continue;
        const delta = doc.length - previous.doc.length;
        if (el.start + delta > changed.end) {
          if (delta) el.start = el.no.start = el.err.start = el.fold.start = el.start + delta;
          continue;
        }
      }
      const line = doc.line(n);
      el.start = el.no.start = el.err.start = el.fold.start = line.from;
      if (only && old && n !== active && n !== this.active &&
          !(line.from <= oldPair && oldPair <= line.to) &&
          !(line.from <= other && other <= line.to) &&
          (doc === previous.doc || line.to < changed.from || line.from > changed.end)) continue;
      const isActive = active === n;
      el.classList.toggle('cm-activeLine',isActive);
      el.classList.toggle('paused-line',paused === n);
      el.no.classList.toggle('breakpoint',!!points?.includes(n));
      el.no.classList.toggle('cm-activeLineGutter',isActive);
      const foldable = structure?.folds.has(line.from);
      const folded = folds.has(line.from);
      if (!!el.fold.firstChild !== !!foldable) {
        el.fold.replaceChildren();
        if (foldable) element(el.fold,'triangle','span');
      }
      if (foldable) {
        el.fold.firstChild.classList.toggle('folded',folded);
        el.fold.firstChild.title = folded ? 'Unfold' : 'Fold';
      }
      const issue = issueAt.get(n);
      if (el.err.issue !== issue) {
        el.err.issue = issue;
        el.err.replaceChildren();
        if (issue) element(el.err,'cm-lint-marker-error','span').title = issue.message;
      }
      const parts = [];
      const add = (a,b,cls) => {
        if (a < line.to && b > line.from)
          parts.push(Math.max(0,a-line.from),Math.min(line.length,b-line.from),cls);
      };
      if (analysis) analysis.marks.between(line.from,line.to,(a,b,style) => add(a,b,style.spec.class));
      else if (this.state.web) highlightWeb(this.state,line.from,line.to,add);
      if (other != null) {
        add(match,match+1,'pair');
        add(other,other+1,'pair');
      }
      const white = line.text.match(/^[ \t]+/);
      if (white) add(line.from,line.from+white[0].length,'guide');
      const tail = line.text.match(/[ \t]+$/);
      if (tail) add(line.from+tail.index,line.to,'cm-trailingSpace');
      for (const d of issues)
        add(Math.min(d.from,doc.length-1),Math.max(d.to,d.from+1),'cm-lintRange-error');
      if (selection.ranges.length > 1 || this.virtual) for (const s of selection.ranges) {
        if (s === selection.main && !clipped) continue;
        add(s.from,s.empty ? s.from+1 : s.to,s.empty ? 'extra-caret' : 'cm-selectionBackground');
      }
      if (this.search) {
        while (hit && hit.from < line.to) {
          add(hit.from,hit.to,hit.from === from && hit.to === to ? 'cm-searchMatch cm-searchMatch-selected' : 'cm-searchMatch');
          if (hit.to > line.to) break;
          hit = this.search.locate(hit.to);
        }
      } else if (marked && marked.length <= line.length) {
        for (let i=line.text.indexOf(marked); i>=0; i=line.text.indexOf(marked,i+marked.length)) {
          const a = i+line.from;
          if (a !== from) add(a,a+marked.length,'cm-selectionMatch');
        }
      }
      decorate(el,line,parts,folded,n === active && caret);
    }
    this.active = active;
    for (const [n,row] of this.rows) if (!rows.has(n)) {
      row.remove(); row.no.remove(); row.err.remove(); row.fold.remove();
    }
    if (firstDraw || this.rows.size !== rows.size || folds.size || !tr) {
      let i = 0;
      for (const n of numbers) {
        const row = rows.get(n);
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
