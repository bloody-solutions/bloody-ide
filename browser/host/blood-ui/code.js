import { editorRecords, colourCount, drawColour } from '../bindings.js';

// Preserve the lexer's UTF-16 boundaries for the Blood UI wire protocol.
// Project strings are always text, including inside inline code and labels.
export function codeFields(source = '', owner = false) {
  if (!source || source.length > 4096) return [0, source, ''];
  const fields = [];
  let at = 0;
  try {
    const { data, nested } = editorRecords(source);
    function token(tag, from, to) {
      if (from > at) fields.push(0, source.slice(at, from));
      fields.push(owner && to === source.length ? 'owner' : tag, source.slice(from, to));
      at = to;
    }
    for (let i = 0; i < data.length; i += 3)
      if (data[i] < colourCount) drawColour(data, i, nested, token);
  } catch {
    return [0, source, ''];
  }
  if (at < source.length) fields.push(0, source.slice(at));
  fields.push('');
  return fields;
}
