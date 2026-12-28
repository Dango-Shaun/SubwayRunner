import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PLAYER_SKINS } from '../src/core/skins.js';

const html = readFileSync('dist-single/index.html', 'utf8');
assert.match(html, /<script[^>]*type="module"/);
assert.doesNotMatch(html, /<script[^>]*\ssrc=|<link[^>]*rel="stylesheet"|window\.__debug/);
for (const skin of PLAYER_SKINS) {
  const model = readFileSync('src/assets/real/' + skin.id + '.glb');
  assert.equal(model.toString('ascii', 0, 4), 'glTF');
  assert.equal(model.readUInt32LE(8), model.length);
  assert.ok(html.includes(model.toString('base64')), '离线版缺少模型 ' + skin.id);
  assert.ok(existsSync('src/assets/portraits/' + skin.id + '.webp'));
}
const site = readFileSync('dist/index.html', 'utf8');
const assets = Array.from(site.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), m => m[1]);
assert.ok(assets.length >= 2);
for (const path of assets) assert.ok(existsSync('dist' + path), path);
console.log('网站入口依赖及 ' + PLAYER_SKINS.length + ' 个离线角色模型检查通过');
