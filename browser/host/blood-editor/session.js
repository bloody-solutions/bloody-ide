import { BloodDocument, documentWasm } from './document.js';
import { webStructure } from './web-syntax.js';

// Workspace navigation and the compiler use UTF-16 offsets throughout.
export class Span {
  constructor(anchor, head = anchor) {
    this.anchor = anchor;
    this.head = head;
    this.from = Math.min(anchor, head);
    this.to = Math.max(anchor, head);
    this.empty = anchor === head;
  }
  eq(other) { return this.anchor === other?.anchor && this.head === other?.head; }
  map(changes) {
    const { anchor, head } = this;
    return new Span(changes.mapPos(anchor, anchor < head ? 1 : -1),
      changes.mapPos(head, head < anchor ? 1 : -1));
  }
}
export const EditorSelection = { cursor: (pos) => new Span(pos) };
function selection(input, length) {
  const clamp = (p) => Math.min(length, Math.max(0, p));
  const ranges = (input.ranges || [input]).map(r =>
    new Span(clamp(r.anchor), clamp(r.head ?? r.anchor)));
  return { ranges, main: ranges.at(-1), eq(other) {
    return ranges.length === other?.ranges?.length && ranges.every((r,i) => r.eq(other.ranges[i]));
  }};
}
export function selectAll(view) {
  view.dispatch({selection: {anchor: 0, head: view.state.doc.length}});
  return true;
}

class Changes {
  constructor(edits, size) {
    this.parts = (Array.isArray(edits) ? edits : edits ? [edits] : [])
      .map(({from, to = from, insert = ''}) => ({from, to, insert: String(insert).replace(/\r\n?/g, '\n')}))
      .filter(c => c.from !== c.to || c.insert.length)
      .sort((a,b) => a.from - b.from);
    let at = 0;
    for (const {from,to} of this.parts) {
      if (!(at <= from && from <= to && to <= size)) throw RangeError('Overlapping or invalid edits');
      at = to;
    }
  }
  iterChangedRanges(f) { for (const part of this.parts) f(part.from, part.to); }
  mapPos(p, assoc = -1) {
    let delta = 0;
    for (const {from,to,insert} of this.parts) {
      if (p < from) break;
      if (p <= to) return delta + documentWasm().doc_map_position(p,from,to,insert.length,Number(assoc > 0));
      delta += insert.length - (to - from);
    }
    return p + delta;
  }
}

// Each revision retains the string required by the compiler and autosave.
// Only the tip owns the live Blood buffer. Old revisions are read lazily for
// range mapping and independent forks, never copied on a cursor move.
class Revision {
  constructor(buffer, source) {
    this.buffer = buffer;
    this.source = source;
    this.length = source.length;
    this.lines = buffer.lines;
  }
  toString() { return this.source; }
  sliceString(from,to) { return this.source.slice(from,to); }
  line(n) {
    if (this.buffer) return this.buffer.line(n,this.source);
    const starts = this.starts ??= this.lineStarts();
    const from = starts[n-1], to = n < starts.length ? starts[n] - 1 : this.length;
    return {from,to,number:n,length:to-from,text:this.source.slice(from,to)};
  }
  lineStarts() {
    const starts = [0];
    for (let i = this.source.indexOf('\n'); i >= 0; i = this.source.indexOf('\n',i+1)) starts.push(i+1);
    return starts;
  }
  lineAt(pos) {
    if (this.buffer) return this.buffer.lineAt(pos,this.source);
    const starts = this.starts ??= this.lineStarts();
    let lo = 0, hi = starts.length;
    while (lo+1 < hi) {
      const mid = (lo+hi) >>> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid;
    }
    return this.line(lo+1);
  }
  fork(range) {
    if (!this.buffer) this.buffer = new BloodDocument(this.source, range.anchor, range.head);
    return this.buffer;
  }
}
export const analysis = Symbol('analysis'), points = Symbol('points');
export class Session {
  constructor({file,prefs,help,inspect,update,debug,web}) {
    const text = file.text.replace(/\r\n?/g, '\n');
    const caret = Math.min(text.length, file.caret || 0);
    this.doc = new Revision(new BloodDocument(text, caret), text);
    this.selection = selection({anchor:caret}, text.length);
    this.readOnly = !!file.binary;
    this.prefs = {...prefs};
    this.web = web;
    this.onUpdate = update;
    this.inspect = inspect;
    this.analysis = inspect?.(this.doc);
    this.structure = web ? webStructure(this) : this.analysis?.structure ?? this.analysis;
    this.help = help;
    this.points = debug ? (file.breakpoints || []).filter(n => n >= 1 && n <= this.doc.lines) : undefined;
    this.paused = 0;
    this.issues = [];
    this.lineBreak = '\n';
    this.history = {past:[],future:[],seq:0,depth:0};
    this.folds = new Set();
  }
  field(id) { return id === points ? this.points : id === analysis ? this.analysis : undefined; }
  facet(id) { return id === this.help?.key ? this.help?.service : undefined; }
  sliceDoc(a,b) { return this.doc.sliceString(a,b); }
  toText(text) { return text.replace(/\r\n?/g, '\n'); }
  changeByRange(fn) {
    const changes = [], ranges = [];
    let diff = 0;
    for (const span of this.selection.ranges) {
      const {changes: c, range: r} = fn(span);
      changes.push(c);
      ranges.push(new Span(r.anchor+diff,r.head+diff));
      diff += c.insert.length - (c.to-c.from);
    }
    return {changes,selection:{ranges}};
  }
  update(spec = {}) {
    const next = Object.assign(Object.create(Session.prototype),this);
    const old = this.doc, sel = this.selection.main;
    const edits = new Changes(this.readOnly ? [] : spec.changes,old.length);
    const buffer = old.fork(sel);
    const history = this.history;
    const replay = spec.replay;
    const event = spec.userEvent;
    const group = spec.project;
    let input = spec.selection, text = old.source;
    if (replay) {
      const stack = history[replay === 'undo' ? 'past' : 'future'];
      const entry = stack.at(-1);
      if (!entry || (entry.changed && !buffer[replay]())) throw Error('This revision is no longer available.');
      stack.pop();
      if (entry.changed) history.depth += replay === "undo" ? -1 : 1;
      history[replay === 'undo' ? 'future' : 'past'].push(entry);
      if (entry.changed) {
        text = buffer.toString();
        let a = 0, b = old.length, end = text.length;
        while (a < b && a < end && old.source[a] === text[a]) a++;
        while (b > a && end > a && old.source[b-1] === text[end-1]) { b--; end--; }
        edits.parts.push({from:a,to:b,insert:text.slice(a,end)});
      }
      input = replay === 'undo' ? entry.before : entry.after;
      history.last = null;
    } else if (edits.parts.length || group) {
      const before = this.selection;
      const after = selection(input || {ranges:before.ranges.map(r => r.map(edits))},
        old.length + edits.parts.reduce((n,c) => n+c.insert.length-c.to+c.from,0));
      const now = performance.now();
      const last = history.last;
      const merge = event && (event === 'type' || event === 'backspace') &&
        last?.event === event && last.after.eq(before) && now-last.time < 650 && !group;
      const id = merge ? last.id : ++history.seq;
      if (edits.parts.length) {
        const first = edits.parts[0].from, end = edits.parts.at(-1).to;
        let inserted = '', at = first;
        for (const c of edits.parts) {
          inserted += text.slice(at,c.from) + c.insert;
          at = c.to;
        }
        if (buffer.anchor !== sel.anchor || buffer.head !== sel.head) buffer.select(sel.anchor,sel.head);
        buffer.replace(first,end,inserted,after.main.anchor,after.main.head,id);
        text = text.slice(0,first) + inserted + text.slice(end);
      }
      input = after;
      const entry = merge ? last : {id,event,before,group,changed:!!edits.parts.length};
      entry.time = now;
      entry.after = after;
      if (!merge) {
        history.past.push(entry);
        if (entry.changed) history.depth++;
      }
      while (history.past.length > 4096 || history.depth > buffer.undoDepth) {
        if (history.past.shift().changed) history.depth--;
      }
      history.future.length = 0;
      history.last = entry;
    }
    const changed = edits.parts.length > 0;
    if (changed) {
      next.doc = new Revision(buffer,text);
      old.buffer = null;
    }
    if (input) next.selection = input === history.last?.after ? input : selection(input, next.doc.length);
    if (!changed && spec.selection && !spec.motion) {
      buffer.select(next.selection.main.anchor,next.selection.main.head);
      history.last = null;
    }
    const tr = {state:next, startState:this, changes:edits, newDoc:next.doc, docChanged:changed,
      selectionSet:!!input, scroll:spec.effects?.scroll ?? spec.scrollIntoView, userEvent:event};
    if (changed) {
      next.analysis = this.inspect?.(next.doc,this.analysis,tr);
      next.structure = this.web ? webStructure(next,old,edits) : next.analysis?.structure ?? next.analysis;
      next.paused = 0;
      if (this.issues.length) next.issues = [];
      next.pendingDiagnostics = this.issues.length > 0 || this.pendingDiagnostics;
      if (this.points?.length)
        next.points = [...new Set(this.points.map(n => next.doc.lineAt(edits.mapPos(old.line(n).from,1)).number))];
      if (this.folds.size)
        next.folds = new Set([...this.folds].map(n => edits.mapPos(n,1)).filter(n => next.structure?.folds.has(n)));
    }
    if (spec.issues) { next.issues = spec.issues; next.pendingDiagnostics = false; }
    if (spec.paused != null) next.paused = spec.paused;
    if (spec.points) next.points = spec.points;
    return tr;
  }
}
export const undo = view => view.replay('undo');
export const redo = view => view.replay('redo');
