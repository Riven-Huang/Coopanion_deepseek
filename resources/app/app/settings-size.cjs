/** Settings-window size in DIP, stored under the app's data directory. */
const { writeFileSync, renameSync } = require('node:fs');
const { readTextFile } = require('./read-text.cjs');

const DEFAULT_SIZE = { width: 1200, height: 820 };
const MIN_SIZE = { width: 880, height: 600 };

function readSettingsSize(file, area, fallback = DEFAULT_SIZE, minimum = MIN_SIZE) {
  let size = fallback;
  try {
    const saved = JSON.parse(readTextFile(file));
    if (Number.isInteger(saved?.width) && Number.isInteger(saved?.height)) size = saved;
  } catch { /* A missing or damaged preference uses the default size. */ }
  const minWidth = Math.min(area.width, minimum.width);
  const minHeight = Math.min(area.height, minimum.height);
  return {
    minWidth, minHeight,
    width: Math.min(area.width, Math.max(minWidth, size.width)),
    height: Math.min(area.height, Math.max(minHeight, size.height)),
  };
}

function saveSettingsSize(file, { width, height }) {
  writeFileSync(file + '.tmp', JSON.stringify({ width, height }) + '\n');
  renameSync(file + '.tmp', file);
}

module.exports = { DEFAULT_SIZE, MIN_SIZE, readSettingsSize, saveSettingsSize };
