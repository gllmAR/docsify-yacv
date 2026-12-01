/**
 * Interactive parameter metadata for live build123d snippets.
 *
 * The same convention as b3d-live is used: a JSON-compatible PARAMETERS list
 * in the Python source, injected as `_B3D_LIVE_PARAMS` before the worker runs.
 */

const PARAMETERS = /^[ \t]*PARAMETERS[ \t]*=[ \t]*(\[[\s\S]*?^[ \t]*\])/m;

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Parse and validate the PARAMETERS list. Malformed entries are ignored.
 * @param {string} source
 * @returns {Array<{name:string,label:string,type:'int'|'float',min:number,max:number,step:number,default:number,unit?:string}>}
 */
export function parseParameters(source) {
  const match = PARAMETERS.exec(String(source || ''));
  if (!match) return [];
  let raw;
  try {
    raw = JSON.parse(match[1].replace(/,\s*([\]}])/g, '$1'));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || seen.has(name)) continue;
    const type = item.type === 'int' ? 'int' : 'float';
    const step = Math.max(type === 'int' ? 1 : 0.0001, finite(item.step, 1));
    let min = finite(item.min, 0);
    let max = finite(item.max, min + step);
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
      default: type === 'int' ? Math.round(initial) : initial,
    };
    if (typeof item.unit === 'string' && item.unit) spec.unit = item.unit;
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
    const value = finite(values[spec.name], spec.default);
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
  const block = `# docsify-yacv: interactive parameters\n_B3D_LIVE_PARAMS = ${JSON.stringify(values)}\n# end docsify-yacv parameters\n`;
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
