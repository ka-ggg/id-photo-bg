/* 证件照换底色 - 核心算法（纯前端，零依赖）
 * 思路：从图片四边出发做连通区域扩散，只替换与边缘连通、且颜色接近背景色的像素；
 * 人物内部即使有与背景相近的颜色（如白衬衫），只要不与边缘连通就不会被误换。
 * 边缘用羽化过渡，避免锯齿和白边。
 * 适用：纯色/近纯色背景的证件照。复杂背景（花纹、景物）效果有限，页面上有说明。
 */
(function (global) {
  'use strict';

  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function colorDist(r1, g1, b1, r2, g2, b2) {
    // 加权欧氏距离（人眼对绿色最敏感），返回值约 0..~765
    var dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
    return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db);
  }

  // 从四角小块取中位色作为背景色样本
  function sampleBackground(data, w, h) {
    var patch = Math.max(2, Math.min(12, Math.floor(Math.min(w, h) / 20)));
    var rs = [], gs = [], bs = [];
    var corners = [[0, 0], [w - patch, 0], [0, h - patch], [w - patch, h - patch]];
    for (var c = 0; c < corners.length; c++) {
      for (var y = corners[c][1]; y < corners[c][1] + patch; y++) {
        for (var x = corners[c][0]; x < corners[c][0] + patch; x++) {
          var i = (y * w + x) * 4;
          rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
        }
      }
    }
    function median(a) { a.sort(function (p, q) { return p - q; }); return a[Math.floor(a.length / 2)]; }
    return [median(rs), median(gs), median(bs)];
  }

  /**
   * 替换背景色。直接修改并返回 data（RGBA 数组）。
   * opts: { bg:[r,g,b] 背景样本色, target:[r,g,b] 新底色,
   *         tolerance: 0..200 容差（越大换得越彻底，也越容易吃掉边缘）,
   *         feather: 羽化宽度（颜色距离单位，默认 30） }
   * 返回 { replaced: 被完全替换的像素数, total: 总像素数 }
   */
  function replaceBackground(data, w, h, opts) {
    var bg = opts.bg, target = opts.target;
    var tol = opts.tolerance == null ? 60 : opts.tolerance;
    var feather = opts.feather == null ? 30 : Math.max(1, opts.feather);
    var limit = tol + feather;
    var total = w * h;
    var dist = new Float32Array(total);
    for (var p = 0; p < total; p++) {
      var i = p * 4;
      dist[p] = colorDist(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]);
    }
    // BFS：从四边出发，只穿过 dist <= limit 的像素
    var mask = new Uint8Array(total);
    var queue = new Int32Array(total);
    var head = 0, tail = 0;
    function seed(p) {
      if (!mask[p] && dist[p] <= limit) { mask[p] = 1; queue[tail++] = p; }
    }
    for (var x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (var y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (head < tail) {
      var cur = queue[head++];
      var cx = cur % w, cy = (cur - cx) / w;
      if (cx > 0) seed(cur - 1);
      if (cx < w - 1) seed(cur + 1);
      if (cy > 0) seed(cur - w);
      if (cy < h - 1) seed(cur + w);
    }
    var replaced = 0;
    for (var q = 0; q < total; q++) {
      if (!mask[q]) continue;
      var j = q * 4;
      var a = (dist[q] - tol) / feather; // 0=全换新底色，1=保留原色
      if (a < 0) a = 0; else if (a > 1) a = 1;
      if (a === 0) replaced++;
      data[j]     = Math.round(target[0] * (1 - a) + data[j] * a);
      data[j + 1] = Math.round(target[1] * (1 - a) + data[j + 1] * a);
      data[j + 2] = Math.round(target[2] * (1 - a) + data[j + 2] * a);
      data[j + 3] = 255;
    }
    return { replaced: replaced, total: total };
  }

  // 按目标宽高比居中裁剪矩形（zoom>1 时裁得更紧，模拟放大）
  function centerCrop(w, h, aspect, zoom) {
    zoom = zoom || 1;
    var cw = w, ch = Math.round(w / aspect);
    if (ch > h) { ch = h; cw = Math.round(h * aspect); }
    cw = Math.max(1, Math.round(cw / zoom));
    ch = Math.max(1, Math.round(ch / zoom));
    return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
  }

  var api = {
    hexToRgb: hexToRgb,
    colorDist: colorDist,
    sampleBackground: sampleBackground,
    replaceBackground: replaceBackground,
    centerCrop: centerCrop
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.IdPhotoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
