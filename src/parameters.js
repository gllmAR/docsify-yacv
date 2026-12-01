/**
 * Interactive parameter metadata for live build123d snippets.
 *
 * The same convention as b3d-live is used: a JSON-compatible PARAMETERS list
 * in the Python source, injected as `_B3D_LIVE_PARAMS` before the worker runs.
 */

const PARAMETERS = /^[ \t]*PARAMETERS[ \t]*=[ \t]*/m;
const PARAMETER_BLOCK = /(?:^|\n)#[ \t]*\/\/\/[ \t]*b3d-params[ \t]*\r?\n([\s\S]*?)\r?\n#[ \t]*\/\/\//m;

/**
 * Extract a balanced JSON array/object after `PARAMETERS =`.
 * @param {string} source
 * @returns {string|null}
 */
function manifestText(source) {
  const match = PARAMETERS.exec(source);
  if (!match) return null;
  const start = match.index + match[0].length;
  const open = source[start];
  if (open !== '[' && open !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Parse and validate the PARAMETERS list. Malformed entries are ignored.
 * @param {string} source
 * @returns {Array<{name:string,label:string,type:'int'|'float',min:number,max:number,step:number,default:number,unit?:string}>}
 */
export function parseParameters(source) {
  const text = String(source || '');
  const block = PARAMETER_BLOCK.exec(text);
  const extracted = manifestText(text);
  if (!block && !extracted) return [];
  let raw;
  try {
    const json = block
      ? block[1].split(/\r?\n/).map(line => line.replace(/^\s*#?\s?/, '')).join('\n')
      : extracted;
    raw = JSON.parse(json.replace(/,\s*([\]}])/g, '$1'));
  } catch {
    return [];
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (Array.isArray(raw.parameters)) raw = raw.parameters;
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || item.id || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || seen.has(name)) continue;
    const kind = String(item.type || 'float').toLowerCase();
    const type = kind === 'enum' ? 'enum'
      : kind === 'int' || kind === 'integer' ? 'int' : 'float';
    const choices = Array.isArray(item.choices) ? item.choices.map(String) : undefined;
    if (type === 'enum' && (!choices || !choices.length)) continue;
    const step = Math.max(type === 'int' ? 1 : type === 'enum' ? 0 : 0.0001,
                          finite(item.step, 1));
    let min = finite(item.min ?? item.minimum, 0);
    let max = finite(item.max ?? item.maximum, min + step);
    if (max <= min) max = min + step;
    const fallback = type === 'int' ? Math.round(min) : min;
    const initial = Math.min(max, Math.max(min, finite(item.default, fallback)));
    seen.add(name);
    const spec = {
      name,
      label: String(item.label || name),
      type,
      min,
      max,
      step,
      default: type === 'enum'
        ? String(item.default ?? choices[0])
        : type === 'int' ? Math.round(initial) : initial,
      ...(type === 'enum' ? { choices } : {}),
    };
    if (typeof item.unit === 'string' && item.unit) spec.unit = item.unit;
    if (typeof item.control === 'string' && item.control) spec.control = item.control;
    if (typeof item.group === 'string' && item.group) spec.group = item.group;
    if (typeof item.help === 'string' && item.help) spec.help = item.help;
    out.push(spec);
  }
  return out;
}

/** @param {ReturnType<typeof parseParameters>} specs */
export function defaultValues(specs) {
  return Object.fromEntries(specs.map(spec => [spec.name, spec.default]));
}

/**
 * Clamp/fill values from the parameter declarations.
 * @param {ReturnType<typeof parseParameters>} specs
 * @param {Record<string, unknown>} [values]
 */
export function normalizeValues(specs, values = {}) {
  const out = {};
  for (const spec of specs) {
    if (spec.type === 'enum') {
      const value = String(values[spec.name] ?? spec.default);
      out[spec.name] = spec.choices.includes(value) ? value : String(spec.default);
      continue;
    }
    const fallback = typeof spec.default === 'number' ? spec.default : spec.min;
    const value = finite(values[spec.name], fallback);
    const clamped = Math.min(spec.max, Math.max(spec.min, value));
    out[spec.name] = spec.type === 'int' ? Math.round(clamped) : Number(clamped.toFixed(6));
  }
  return out;
}

/**
 * Insert the baked parameter globals before the source runs. The insertion is
 * after any `from __future__` import, which must remain the first statement.
 * @param {string} source
 * @param {Record<string, number>} values
 */
export function withParameters(source, values) {
  if (!values || Object.keys(values).length === 0) return source;
  const literal = JSON.stringify(values);
  const block = `# docsify-yacv: b3d-params/1 values\nB3D_PARAMS = ${literal}\n_B3D_LIVE_PARAMS = B3D_PARAMS\n# end docsify-yacv parameters\n`;
  const lines = String(source || '').split('\n');
  let insert = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*from\s+__future__\s+import\b/.test(lines[i])) continue;
    insert = i + 1;
    if (lines[i].includes('(') && !lines[i].includes(')')) {
      while (insert < lines.length) {
        const line = lines[insert++];
        if (line.includes(')')) break;
      }
    }
  }
  lines.splice(insert, 0, block);
  return lines.join('\n');
}


/**
 * A standalone variation: source with baked parameter values and a dependency
 * header. Local Python imports are not bundled by the docsify plugin.
 * @param {string} source
 * @param {Record<string, number>} values
 * @param {string} [dependencyNote]
 */
export function standalonePartPy(source, values, dependencyNote = 'build123d and optional b3d-kit') {
  const header = [
    '# Self-contained docsify-yacv variation',
    '# Parameters are baked below; edit them or the source defaults.',
    `# Runtime dependencies: ${dependencyNote}.`,
    '',
  ].join('\n');
  return header + withParameters(source, values);
}
