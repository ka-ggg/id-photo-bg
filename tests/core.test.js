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


// ---------------------------------------------------------------------------
// 规格库 / 精确像素 / 限 KB 升级（2026-12-25）
// ---------------------------------------------------------------------------

// 规格库完整性：至少 4 个带官方出处的报名规格 + 原有通用一/二/小二寸
assert.ok(Array.isArray(core.SPECS), 'core.SPECS 应为数组');
assert.ok(core.SPECS.length >= 7, '规格库至少 7 条');
assert.deepStrictEqual(core.validateSpecs(core.SPECS), [], '规格库数据应通过完整性校验');
const specKeys = core.SPECS.map(s => s.key);
['jiaoshi-bm', 'jiaoshi-rd', 'guokao', 'passport', 'one-inch', 'two-inch', 'small-two-inch']
  .forEach(k => assert.ok(specKeys.includes(k), '缺少规格 ' + k));
const official = core.SPECS.filter(s => s.official);
assert.ok(official.length >= 4, '至少 4 个带官方出处的规格');
official.forEach(s => {
  assert.ok(/^https?:\/\//.test(s.sourceUrl), s.key + ' 出处 URL 应为 http(s)');
  assert.ok(s.sourceName && s.sourceName.length > 4, s.key + ' 应写明出处名称');
  assert.ok(s.sourceQuote && s.sourceQuote.length > 10, s.key + ' 应附出处关键句');
});
['jiaoshi-bm', 'jiaoshi-rd', 'guokao', 'passport'].forEach(k => {
  const s = core.getSpec(k);
  assert.strictEqual(s.official, true, k + ' 应标记官方出处');
});
// 教资报名：白底 / JPG / ≤200KB / 295×413
{
  const s = core.getSpec('jiaoshi-bm');
  assert.strictEqual(s.bgHex.toLowerCase(), '#ffffff');
  assert.strictEqual(s.format, 'jpg');
  assert.strictEqual(s.maxKB, 200);
  assert.strictEqual(s.width, 295);
  assert.strictEqual(s.height, 413);
  assert.ok(/200\s*K/i.test(s.sourceQuote), '教资出处关键句应含 200K');
  assert.ok(/像素/.test(s.note), '教资 note 应说明像素非全国统一');
  const generic = core.getSpec('one-inch');
  assert.strictEqual(generic.official, false, '通用一寸不是官方报名规格');
  assert.strictEqual(generic.width, 295);
  assert.strictEqual(core.getSpec('two-inch').width, 413);
  assert.strictEqual(core.getSpec('small-two-inch').height, 531);
  const rd = core.getSpec('jiaoshi-rd');
  assert.strictEqual(rd.maxKB, 190);
  assert.ok(rd.extraSources && rd.extraSources.length >= 1, '认定应附像素范围出处');
  const gk = core.getSpec('guokao');
  assert.strictEqual(gk.minKB, 20);
  assert.strictEqual(gk.maxKB, 100);
  assert.ok(/照片处理工具/.test(gk.note), '国考必须注明需再用官方照片处理工具');
  const pp = core.getSpec('passport');
  assert.strictEqual(pp.width, 354);
  assert.strictEqual(pp.height, 472);
  assert.strictEqual(pp.minKB, 20);
  assert.strictEqual(pp.maxKB, 80);
}

// KB 预算：1000/1024 进制都安全的余量，不靠缩像素
assert.strictEqual(core.KB_MARGIN, 0.97);
assert.deepStrictEqual(core.sizeBudget(200), { maxBytes: 198656, minBytes: 0 });
assert.deepStrictEqual(core.sizeBudget(100, 20), { maxBytes: 99328, minBytes: 20480 });
assert.ok(core.sizeBudget(200).maxBytes < 200000, '预算应小于 1000 进制的 200KB');
assert.ok(core.sizeBudget(200).maxBytes < 204800, '预算应小于 1024 进制的 200KB');
{
  const jiashi = core.getSpec('jiaoshi-bm');
  assert.strictEqual(core.checkJpegSize(198656, jiashi).ok, true, '预算内应达标');
  assert.strictEqual(core.checkJpegSize(198657, jiashi).ok, false, '超 1 字节应不达标');
  const gk = core.getSpec('guokao');
  assert.strictEqual(core.checkJpegSize(20480, gk).ok, true, '等于下限应达标');
  assert.strictEqual(core.checkJpegSize(20479, gk).status, 'belowMin');
  assert.strictEqual(core.checkJpegSize(99329, gk).status, 'tooLarge');
  assert.strictEqual(core.formatKB(204800), '200.0 KB');
  assert.strictEqual(core.formatKB(198656), '194.0 KB');
}

// 精确像素：自定义校验、中心裁剪、16MP 上限
assert.strictEqual(core.MAX_OUTPUT_PIXELS, 16000000);
assert.deepStrictEqual(core.clampPixels(5000, 5000, 16000000), { width: 4000, height: 4000, clamped: true });
assert.deepStrictEqual(core.clampPixels(295, 413, 16000000), { width: 295, height: 413, clamped: false });
{
  const plan = core.planOutput({ srcWidth: 800, srcHeight: 1200, outWidth: 295, outHeight: 413, zoom: 1 });
  assert.strictEqual(plan.ok, true);
  assert.strictEqual(plan.width, 295);
  assert.strictEqual(plan.height, 413);
  assert.strictEqual(plan.clamped, false);
  const crop = plan.sourceCrop;
  assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.w <= 800 && crop.y + crop.h <= 1200);
  assert.ok(Math.abs(crop.w / crop.h - 295 / 413) < 0.01, '裁剪比例应匹配目标');
  const custom = core.planOutput({ srcWidth: 900, srcHeight: 900, outWidth: 358, outHeight: 441, zoom: 1.2 });
  assert.strictEqual(custom.ok, true);
  assert.strictEqual(custom.width, 358);
  assert.strictEqual(custom.height, 441);
  assert.ok(custom.zoom === 1.2 || custom.sourceCrop.w < 900, '放大应影响裁剪');
  const clamped = core.planOutput({ srcWidth: 800, srcHeight: 1200, outWidth: 5000, outHeight: 5000, zoom: 1 });
  assert.strictEqual(clamped.ok, true);
  assert.strictEqual(clamped.clamped, true);
  assert.strictEqual(clamped.width * clamped.height, 16000000);
  assert.strictEqual(core.planOutput({ srcWidth: 800, srcHeight: 1200, outWidth: 0, outHeight: 413 }).ok, false);
  assert.strictEqual(core.planOutput({ srcWidth: 800, srcHeight: 1200, outWidth: NaN, outHeight: 413 }).ok, false);
  const orig = core.planOutput({ srcWidth: 600, srcHeight: 800, outWidth: 600, outHeight: 800, preserveSourceAspect: true });
  assert.deepStrictEqual(orig.sourceCrop, { x: 0, y: 0, w: 600, h: 800 });
}

// 文件名：含规格 / 底色 / 尺寸 / KB
assert.strictEqual(core.buildFileName({
  specName: '教资报名', bgName: '白底', width: 295, height: 413, bytes: 198656, format: 'jpg'
}), '证件照-教资报名-白底-295x413-194KB.jpg');
assert.strictEqual(core.buildFileName({
  specName: '自定义', bgName: '自定义#00aaff', width: 358, height: 441, bytes: 100000, format: 'png'
}), '证件照-自定义-自定义#00aaff-358x441-98KB.png');

// 质量二分：默认 0.92；超上限向下找；低于下限向上找；失败明确报状态
(async function () {
  // 默认质量在预算内且无下限 → 直接用 0.92，只编码一次
  let r = await core.findJpegQuality(async q => Math.round(1000 * q), { maxBytes: 920, minBytes: 0 });
  assert.strictEqual(r.quality, 0.92);
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.attempts.length, 1);

  // 0.92 超上限：向下二分，最终字节 ≤ 上限，且质量接近理论阈值 0.4472
  r = await core.findJpegQuality(async q => Math.round(1000000 * q * q), { maxBytes: 200000, minBytes: 0 });
  assert.strictEqual(r.status, 'ok');
  assert.ok(r.bytes <= 200000, '最终字节应在上限内: ' + r.bytes);
  assert.ok(r.quality > 0.43 && r.quality < 0.46, '质量应接近阈值: ' + r.quality);
  assert.ok(r.attempts.length >= 4 && r.attempts.length <= 12, '二分步数应合理: ' + r.attempts.length);

  // 低于下限：提高质量；到 1.0 仍不够 → 报 belowMin，不静默
  r = await core.findJpegQuality(async q => Math.round(5000 * q), { maxBytes: 100000, minBytes: 6000 });
  assert.strictEqual(r.status, 'belowMin');
  assert.ok(r.attempts.length >= 2);

  // 低于下限但提高质量可满足
  r = await core.findJpegQuality(async q => Math.round(60000 * q), { maxBytes: 60000, minBytes: 60000 });
  assert.strictEqual(r.status, 'ok');
  assert.ok(r.bytes >= 60000 && r.bytes <= 60000);
  assert.ok(r.quality >= 0.99, '应提高到最高质量附近: ' + r.quality);

  // 同时有上下限：二分后落在区间内
  r = await core.findJpegQuality(async q => Math.round(100000 * q), { maxBytes: 70000, minBytes: 50000 });
  assert.strictEqual(r.status, 'ok');
  assert.ok(r.bytes >= 50000 && r.bytes <= 70000, '应落在上下限内: ' + r.bytes);

  // 压不到上限：最低质量仍超上限 → tooLarge
  r = await core.findJpegQuality(async () => 70000, { maxBytes: 60000, minBytes: 0 });
  assert.strictEqual(r.status, 'tooLarge');
  assert.ok(r.attempts.length >= 2);
  assert.strictEqual(r.withinBudget, false);

  console.log('all core tests passed');
})().catch(err => { console.error(err); process.exit(1); });
