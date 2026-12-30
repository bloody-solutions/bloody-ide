// Convert pinned static vector data to a Blood lookup table during compilation.
// No icon lookup or SVG generation runs in JavaScript in the browser.
import { writeFileSync } from 'node:fs';
import * as lucide from 'lucide';
import { marks, ornaments } from '../sigils.js';

const keys = `
Files PanelsTopLeft Search Braces Settings BookOpen FilePlus FileText FolderOpen Folder FolderPlus
ArrowLeft ArrowRight ChevronRight ChevronDown Save Download Archive X Plus Ellipsis Maximize Minimize
PanelLeft PanelLeftClose PanelLeftOpen ChevronsDownUp Check CheckCircle2 CircleAlert CircleX
TriangleAlert Undo2 Redo2 Keyboard Box Package Hash AtSign Waypoints Trash2 Pencil WrapText
CaseSensitive FileSearch Code Map HardDrive Menu Info Play Square Bug SquareTerminal FlaskConical
ArrowDownToLine ArrowUpFromLine CornerDownRight RotateCw CircleDot SendHorizontal Clipboard
Copy Scissors TextSelect
`.trim().split(/\s+/);

function shape([tag, attrs, children = []]) {
  const values = Object.entries(attrs).map(([name, value]) => {
    if (/[<"&$]/.test(value)) throw new Error('Unsupported SVG value');
    return ' ' + name + '="' + value + '"';
  });
  return '<' + tag + values.join('') + '>' + children.map(shape).join('') + '</' + tag + '>';
}

function lookup(name, entries) {
  const rows = entries.map(([key, markup]) =>
    '    if key == ' + JSON.stringify(key) + ' { return ' + JSON.stringify(markup) + ' }');
  return 'priv fn ' + name + '(key: str) -> str {\n' + rows.join('\n') + '\n    ""\n}\n';
}
const shapes = keys.map(key => {
  const art = ornaments[key] ? '<g class="inlay">' + ornaments[key] + '</g>' : '';
  return [key, lucide[key].map(shape).join('') + art];
});
writeFileSync(process.argv[2], 'namespace chrome\n\n' +
  lookup('glyph', shapes) + '\n' + lookup('sigil', Object.entries(marks)));
