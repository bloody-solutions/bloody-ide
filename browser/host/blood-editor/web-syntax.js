import { parser as html, configureNesting } from '@lezer/html';
import { parser as css } from '@lezer/css';
import { parser as js } from '@lezer/javascript';
import { tagHighlighter, highlightTree, tags as t } from '@lezer/highlight';
import { TreeFragment } from '@lezer/common';

export const parsers = {
  HTML: html.configure({wrap: configureNesting(
    [{tag:'style',parser:css},{tag:'script',parser:js}],
    [{name:'style', parser:css.configure({top:'Styles'})}])}),
  CSS: css, JavaScript: js, JSON: js.configure({top:'SingleExpression'}),
};
const trees = new WeakMap();
export function syntaxTree(state) {
  let tree = trees.get(state.doc);
  if (!tree) {
    tree = parsers[state.web].parse(state.doc.source);
    trees.set(state.doc,tree);
  }
  return tree;
}
export function webStructure(state, previous, edits) {
  const {doc} = state, folds = new Map(), pairs = new Map();
  if (doc.length > 1500000) return {folds,pairs};
  const old = previous && trees.get(previous);
  if (old) {
    let delta = 0;
    const changed = edits.parts.map(({from,to,insert}) => {
      const fromB = from + delta, toB = fromB + insert.length;
      delta = toB - to;
      return {fromA:from,toA:to,fromB,toB};
    });
    const fragments = TreeFragment.applyChanges(TreeFragment.addTree(old),changed);
    trees.set(doc,parsers[state.web].parse(doc.source,fragments));
  }
  syntaxTree(state).iterate({enter(cursor) {
    if (!/^(Element|Block|ArrayExpression|ObjectExpression|ArgList|ParamList|ParenthesizedExpression)$/.test(cursor.name)) return;
    const {firstChild:left,lastChild:right} = cursor.node;
    if (!left || !right || right.type.isError || left.to > right.from) return;
    if (cursor.name === 'Element') {
      if (left.name !== 'OpenTag' || right.name !== 'CloseTag') return;
    } else {
      if (!/^[{[(]$/.test(left.name)) return;
      pairs.set(left.from,right.from);
      pairs.set(right.from,left.from);
    }
    const line = doc.lineAt(left.to);
    if (line.to < right.from && !folds.has(line.from))
      folds.set(line.from,{from:left.to,to:right.from});
  }});
  return {folds,pairs};
}
const colours = tagHighlighter([
    { tag: [t.tagName, t.keyword, t.modifier], class: 'tok1' },
    { tag: [t.className, t.labelName, t.typeName], class: 'tok2' },
    { tag: [t.propertyName, t.function(t.variableName)], class: 'tok3' },
    { tag: [t.attributeValue, t.string, t.character], class: 'tok4' },
    { tag: [t.number, t.color, t.bool], class: 'tok5' },
    { tag: [t.comment, t.meta], class: 'tok6' },
    { tag: [t.attributeName, t.unit], class: 'tok8' },
    { tag: [t.operator, t.angleBracket], class: 'tok10' },
    { tag: t.punctuation, class: 'tok11' },
    { tag: [t.atom, t.variableName], class: 'tok14' },
  ]);
export function highlightWeb(state,from,to,add) {
  if (state.doc.length <= 1500000) highlightTree(syntaxTree(state),colours,add,from,to);
}
export function localOptions(ctx) {
  const match = ctx.matchBefore(/[\w$]*/);
  if (!match || (!ctx.explicit && !match.text) || ctx.state.doc.length > 1500000) return;
  const names = new Set();
  syntaxTree(ctx.state).iterate({enter(n) {
    if (n.name === 'VariableDefinition' || n.name === 'PropertyDefinition')
      names.add(ctx.state.sliceDoc(n.from,n.to));
  }});
  const options = [...names].map(label => ({label,type:'variable',detail:'local'}));
  const keywords = ctx.state.web === 'JSON' ? 'false true null' :
    'async await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof var void while yield';
  for (const label of keywords.split(' ')) options.push({label,type:'keyword'});
  return {from:match.from,options};
}
