const { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { dirname } = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_BYTES = 1024 * 1024;
const MAX_PRESETS = 30;

function personalityPresets(file) {
  function read() {
    try {
      const presets = JSON.parse(readFileSync(file, 'utf8'));
      if (!Array.isArray(presets)) throw new Error('Invalid personality preset file');
      return presets;
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  function write(presets) {
    mkdirSync(dirname(file), { recursive: true });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temp, JSON.stringify(presets, null, 2), { encoding: 'utf8', flag: 'wx' });
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  }

  const validText = (value) => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= MAX_BYTES;
  const reply = (presets) => Response.json({ presets });
  const fail = (error, status = 400) => Response.json({ error }, { status });

  return async (request) => {
    try {
      if (request.method === 'GET') return reply(read());
      if (request.method !== 'POST') return fail('method', 405);
      const body = await request.json().catch(() => null);
      if (!body) return fail('invalid');
      const presets = read();
      if (body.action === 'remove' && typeof body.id === 'string') {
        const saved = presets.filter(({ id }) => id !== body.id);
        if (saved.length !== presets.length) write(saved);
        return reply(saved);
      }
      if (body.action !== 'save') return fail('invalid');
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length > 48 || /[\x00-\x1f]/.test(name)) return fail('name');
      if (!validText(body.content)) return fail('content');
      if (presets.length >= MAX_PRESETS) return fail('limit', 409);
      if (presets.some((preset) => preset.name.toLowerCase() === name.toLowerCase())) return fail('duplicate', 409);

      if (!presets.length && validText(body.baseline) && body.baseline !== body.content) {
        presets.push({ id: randomUUID(), name: null, content: body.baseline });
      }
      presets.push({ id: randomUUID(), name, content: body.content });
      write(presets);
      return reply(presets);
    } catch (error) {
      console.warn('[personality-presets] ' + (error.code ?? error.name));
      return fail('storage', 500);
    }
  };
}

module.exports = { personalityPresets };
