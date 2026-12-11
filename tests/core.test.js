'use strict';
const assert = require('assert');
const core = require('../core.js');

// hexToRgb
assert.deepStrictEqual(core.hexToRgb('#438edb'), [67, 142, 219]);
assert.deepStrictEqual(core.hexToRgb('ffffff'), [255, 255, 255]);
assert.strictEqual(core.hexToRgb('nope'), null);

// 构造 40x40 图：绿色背景，中央肤色圆（方块代替），方块内嵌一块与背景同色的区域（模拟白衬衫误换保护）
function makeImage() {
  const w = 40, h = 40;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let rgb = [0, 180, 0]; // 绿底
    if (x >= 10 && x < 30 && y >= 10 && y < 30) rgb = [230, 190, 160]; // 人物
    if (x >= 17 && x < 23 && y >= 17 && y < 23) rgb = [0, 180, 0]; // 内部同色块（不连通边缘）
    data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255;
  }
  return { data, w, h };
}
function px(img, x, y) { const i = (y * img.w + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; }

const img = makeImage();
assert.deepStrictEqual(core.sampleBackground(img.data, img.w, img.h), [0, 180, 0]);
const res = core.replaceBackground(img.data, img.w, img.h, {
  bg: [0, 180, 0], target: [67, 142, 219], tolerance: 60, feather: 30
});
assert.deepStrictEqual(px(img, 0, 0), [67, 142, 219], '角落应换成蓝底');
assert.deepStrictEqual(px(img, 39, 39), [67, 142, 219], '右下角应换成蓝底');
assert.deepStrictEqual(px(img, 12, 12), [230, 190, 160], '人物区域不应被换');
assert.deepStrictEqual(px(img, 20, 20), [0, 180, 0], '内部与背景同色但不连通边缘的区域不应被误换');
assert.ok(res.replaced > 800 && res.replaced <= 1200, '替换像素数合理: ' + res.replaced);

// 羽化：边缘过渡像素应介于原色与新底色之间
const img2 = makeImage();
// 在人物左边缘外一列做渐变色
for (let y = 10; y < 30; y++) { const i = (y * 40 + 9) * 4; img2.data[i] = 30; img2.data[i + 1] = 175; img2.data[i + 2] = 30; }
core.replaceBackground(img2.data, 40, 40, { bg: [0, 180, 0], target: [255, 255, 255], tolerance: 40, feather: 80 });
const edge = px(img2, 9, 20);
assert.ok(edge[0] > 30 && edge[0] < 255, '羽化像素应为中间色: ' + edge);

// centerCrop：一寸比例 295/413
const c = core.centerCrop(1000, 1000, 295 / 413, 1);
assert.ok(Math.abs(c.w / c.h - 295 / 413) < 0.01 && c.h === 1000, JSON.stringify(c));
const c2 = core.centerCrop(800, 1200, 295 / 413, 1);
assert.ok(c2.w <= 800 && c2.h <= 1200 && Math.abs(c2.w / c2.h - 295 / 413) < 0.01, JSON.stringify(c2));

console.log('all core tests passed');
