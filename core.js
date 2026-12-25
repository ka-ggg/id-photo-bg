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


  // ---------------------------------------------------------------------
  // 升级（2026-12-25）：报名规格库 / 精确像素 / 限 KB
  // ---------------------------------------------------------------------
  var KB_MARGIN = 0.97;              // 上限预留 3% 余量，同时满足 1000/1024 进制
  var MAX_OUTPUT_PIXELS = 16000000;  // 1600 万像素，防止画布超限

  // 规格数据：sourceName/sourceUrl/sourceQuote 为核查时的官方页面与原文关键句。
  // official=false 的条目是工具沿用尺寸，不对应具体官方报名规格。
  var SPECS = [
    {
      key: 'jiaoshi-bm',
      official: true,
      group: '报名规格',
      name: '教资笔试/面试报名',
      shortName: '教资报名',
      width: 295,
      height: 413,
      bgHex: '#ffffff',
      format: 'jpg',
      maxKB: 200,
      minKB: null,
      sourceName: '中国教育考试网《考试如何报名？》',
      sourceUrl: 'https://ntce.neea.edu.cn/html1/report/2307/272-1.htm',
      sourceQuote: '上传证件照（免冠、正面、彩色、白底，JPG/JPEG格式，不大于200K）。',
      extraSources: [
        {
          name: '四川省教育考试院 2026 年下半年中小学教师资格考试（面试）报名公告',
          url: 'https://www.sceea.cn/Html/202610/Newsdetail_4995.html',
          quote: '本人近6个月以内的免冠、正面、彩色、白底证件照；照片文件不大于200KB，格式为jpg/jpeg。',
          official: true
        }
      ],
      verifiedAt: '2026-12-25',
      note: '官方页面未给统一像素/DPI；295×413（一寸）为本工具采用的安全尺寸，像素与比例以本省公告和报名系统提示为准。'
    },
    {
      key: 'jiaoshi-rd',
      official: true,
      group: '报名规格',
      name: '教资认定网报',
      shortName: '教资认定',
      width: 295,
      height: 413,
      bgHex: '#ffffff',
      format: 'jpg',
      maxKB: 190,
      minKB: null,
      sourceName: '中国教师资格网 · 湖北省2026年上半年中小学教师资格认定公告',
      sourceUrl: 'https://www.jszg.edu.cn/pages/html/107/a7745792422526.html',
      sourceQuote: '在系统中上传的照片应为近期免冠正面1寸彩色白底证件照，文件格式为JPEG/JPG格式，大小不超过190KB。',
      extraSources: [
        {
          name: '中国教师资格网 · 重庆市2021年中小学教师资格认定通知（像素范围出处）',
          url: 'https://www.jszg.edu.cn/pages/html/107/a21489.html',
          quote: '格式为：JPG/JPEG，彩色白底，不大于200kb，宽290-300像素，高408-418像素。',
          official: true
        }
      ],
      verifiedAt: '2026-12-25',
      note: '2026年公告只写“1寸”和≤190KB；宽290–300、高408–418（本工具取295×413）来自2021年重庆公告，各省/年份可能不同，以本省最新公告为准。'
    },
    {
      key: 'guokao',
      official: true,
      group: '报名规格',
      name: '国考报名 · 源照片',
      shortName: '国考源照片',
      width: 295,
      height: 413,
      bgHex: '#ffffff',
      format: 'jpg',
      maxKB: 100,
      minKB: 20,
      sourceName: '中央机关及其直属机构2027年度考试录用公务员报考指南',
      sourceUrl: 'http://bm.scs.gov.cn/pp/gkweb/core/web/ui/business/article/articledetail.html?ArticleId=8a81f6d8a129c66701a132bae3a70082',
      sourceQuote: '源照片要求：报考人员本人近期免冠正面电子证件照片（蓝底或白底证件照，JPG或JPEG格式，照片宽度不低于295像素，高度不低于413像素），照片不得美化、修饰。',
      extraSources: [],
      verifiedAt: '2026-12-25',
      note: '必须再用报名系统的“照片处理工具”处理并保存后才能上传；官方指南未写KB限制，这里的20–100KB是常见第三方汇总（非官方原文），以处理工具提示为准。蓝底亦可。'
    },
    {
      key: 'passport',
      official: true,
      group: '报名规格',
      name: '护照/出入境证件',
      shortName: '护照',
      width: 354,
      height: 472,
      bgHex: '#ffffff',
      format: 'jpg',
      maxKB: 80,
      minKB: 20,
      sourceName: '国家移民管理局《出入境证件相片照相指引》（2019-04-03）',
      sourceUrl: 'https://www.nia.gov.cn/n741445/n763221/c888875/content.html',
      sourceQuote: '数字相片：图像尺寸宽354-480像素、高472-640像素，宽高比3:4；文件格式JPEG；图像文件大小范围20KB到80KB；背景色为白色、浅灰色或淡蓝色。',
      extraSources: [
        {
          name: '国家移民管理局《出入境证件“全程网办”照片提交指引》（2024-05-25）',
          url: 'https://www.nia.gov.cn/n741445/n741604/n1787214/c1830715/content.html',
          quote: '照片宽度应在400像素～1000像素之间，宽高比3:4，白色或浅蓝色背景。',
          official: true
        }
      ],
      verifiedAt: '2026-12-25',
      note: '数字相片规格见官网页面内的图片附件；本工具用下限354×472。全程网办试点另有400–1000px宽口径，办理前以具体渠道说明为准。'
    },
    {
      key: 'one-inch',
      official: false,
      group: '通用尺寸',
      name: '一寸',
      shortName: '一寸',
      width: 295,
      height: 413,
      bgHex: '#438edb',
      format: 'jpg',
      maxKB: null,
      minKB: null,
      sourceName: '通用一寸（本工具沿用尺寸，非官方报名规格）',
      sourceUrl: '',
      sourceQuote: '',
      extraSources: [],
      verifiedAt: '2026-12-25',
      note: '通用输出尺寸，不由官方公告约束；报名请优先选择上方带官方出处的规格，底色可自由更换。'
    },
    {
      key: 'two-inch',
      official: false,
      group: '通用尺寸',
      name: '二寸',
      shortName: '二寸',
      width: 413,
      height: 579,
      bgHex: '#438edb',
      format: 'jpg',
      maxKB: null,
      minKB: null,
      sourceName: '通用二寸（本工具沿用尺寸，非官方报名规格）',
      sourceUrl: '',
      sourceQuote: '',
      extraSources: [],
      verifiedAt: '2026-12-25',
      note: '通用输出尺寸，不由官方公告约束；报名请优先选择上方带官方出处的规格，底色可自由更换。'
    },
    {
      key: 'small-two-inch',
      official: false,
      group: '通用尺寸',
      name: '小二寸',
      shortName: '小二寸',
      width: 413,
      height: 531,
      bgHex: '#438edb',
      format: 'jpg',
      maxKB: null,
      minKB: null,
      sourceName: '通用小二寸（本工具沿用尺寸，非官方报名规格）',
      sourceUrl: '',
      sourceQuote: '',
      extraSources: [],
      verifiedAt: '2026-12-25',
      note: '通用输出尺寸，不由官方公告约束；报名请优先选择上方带官方出处的规格，底色可自由更换。'
    }
  ];

  function getSpec(key) {
    for (var i = 0; i < SPECS.length; i++) if (SPECS[i].key === key) return SPECS[i];
    return null;
  }

  function hostnameOf(url) {
    try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
  }

  function validateSpecs(specs) {
    var errors = [];
    if (!Array.isArray(specs) || specs.length < 1) return ['SPECS must be a non-empty array'];
    var seen = {};
    specs.forEach(function (s, i) {
      var tag = s && s.key ? s.key : ('#' + i);
      if (!s || typeof s !== 'object') { errors.push(tag + ': not an object'); return; }
      ['key', 'name', 'format', 'note'].forEach(function (f) {
        if (typeof s[f] !== 'string' || !s[f].trim()) errors.push(tag + ': missing ' + f);
      });
      if (!Number.isInteger(s.width) || s.width < 1) errors.push(tag + ': invalid width');
      if (!Number.isInteger(s.height) || s.height < 1) errors.push(tag + ': invalid height');
      if (!/^#[0-9a-f]{6}$/i.test(s.bgHex || '')) errors.push(tag + ': invalid bgHex');
      if (s.format !== 'jpg' && s.format !== 'png') errors.push(tag + ': invalid format');
      if (s.maxKB != null && !(Number(s.maxKB) > 0)) errors.push(tag + ': invalid maxKB');
      if (s.minKB != null && !(Number(s.minKB) >= 0)) errors.push(tag + ': invalid minKB');
      if (s.minKB != null && s.maxKB != null && Number(s.minKB) >= Number(s.maxKB)) errors.push(tag + ': minKB must be < maxKB');
      if (typeof s.sourceName !== 'string' || !s.sourceName.trim()) errors.push(tag + ': missing sourceName');
      if (s.sourceUrl && !/^https?:\/\//.test(s.sourceUrl)) errors.push(tag + ': sourceUrl must be http(s)');
      if (seen[s.key]) errors.push(tag + ': duplicate key');
      seen[s.key] = true;
      if (s.official) {
        if (!s.sourceUrl) errors.push(tag + ': official spec needs sourceUrl');
        else {
          var host = hostnameOf(s.sourceUrl);
          if (!/(^|\.)(gov\.cn|edu\.cn)$/i.test(host)) errors.push(tag + ': official source should be on .gov.cn/.edu.cn, got ' + host);
        }
        if (!s.sourceQuote || s.sourceQuote.trim().length < 10) errors.push(tag + ': official spec needs sourceQuote');
      }
      (s.extraSources || []).forEach(function (x, j) {
        if (!x || !x.name || !/^https?:\/\//.test(x.url || '')) errors.push(tag + ': invalid extraSources[' + j + ']');
      });
    });
    return errors;
  }

  function sizeBudget(maxKB, minKB) {
    var maxBytes = maxKB == null ? null : Math.floor(Number(maxKB) * 1024 * KB_MARGIN);
    var minBytes = minKB ? Math.ceil(Number(minKB) * 1024) : 0;
    return { maxBytes: maxBytes, minBytes: minBytes };
  }

  function checkJpegSize(bytes, spec) {
    var maxKB = spec && spec.maxKB != null ? spec.maxKB : null;
    var minKB = spec && spec.minKB ? spec.minKB : null;
    var b = sizeBudget(maxKB, minKB);
    var withinMax = b.maxBytes == null ? true : bytes <= b.maxBytes;
    var withinMin = bytes >= b.minBytes;
    return {
      ok: withinMax && withinMin,
      withinMax: withinMax,
      withinMin: withinMin,
      maxBytes: b.maxBytes,
      minBytes: b.minBytes,
      status: withinMax ? (withinMin ? 'ok' : 'belowMin') : 'tooLarge'
    };
  }

  function formatKB(bytes) {
    return (bytes / 1024).toFixed(1) + ' KB';
  }

  function clampPixels(w, h, maxPixels) {
    var W = Math.floor(Number(w)), H = Math.floor(Number(h));
    var limit = maxPixels == null ? MAX_OUTPUT_PIXELS : Number(maxPixels);
    if (!isFinite(W) || !isFinite(H) || W < 1 || H < 1) return null;
    if (W * H <= limit) return { width: W, height: H, clamped: false };
    var scale = Math.sqrt(limit / (W * H));
    var nw = Math.max(1, Math.floor(W * scale));
    var nh = Math.max(1, Math.floor(H * scale));
    return { width: nw, height: nh, clamped: true };
  }

  function planOutput(opts) {
    opts = opts || {};
    var srcW = Math.round(Number(opts.srcWidth)), srcH = Math.round(Number(opts.srcHeight));
    if (!isFinite(srcW) || !isFinite(srcH) || srcW < 1 || srcH < 1) return { ok: false, error: '原图尺寸无效' };
    var outW = Number(opts.outWidth), outH = Number(opts.outHeight);
    if (!isFinite(outW) || !isFinite(outH) || Math.floor(outW) !== outW || Math.floor(outH) !== outH || outW < 1 || outH < 1) {
      return { ok: false, error: '输出像素必须是正整数' };
    }
    var clamped = clampPixels(outW, outH, opts.maxPixels);
    if (!clamped) return { ok: false, error: '输出像素无效' };
    var crop;
    if (opts.preserveSourceAspect) {
      crop = { x: 0, y: 0, w: srcW, h: srcH };
    } else {
      var zoom = Math.max(1, Number(opts.zoom) || 1);
      crop = centerCrop(srcW, srcH, clamped.width / clamped.height, zoom);
    }
    return {
      ok: true,
      width: clamped.width,
      height: clamped.height,
      clamped: clamped.clamped,
      requestedWidth: outW,
      requestedHeight: outH,
      sourceCrop: crop
    };
  }

  function buildFileName(opts) {
    opts = opts || {};
    var ext = opts.format === 'png' ? 'png' : 'jpg';
    var kb = Math.max(1, Math.round(Number(opts.bytes || 0) / 1024));
    return '证件照-' + (opts.specName || '自定义') + '-' + (opts.bgName || '自定义底色') +
      '-' + opts.width + 'x' + opts.height + '-' + kb + 'KB.' + ext;
  }

  // 按字节上限/下限搜索最高可用 JPEG 质量。encode(q) 需返回 Promise<number|Blob>。
  // 默认质量 0.92；超上限向下二分；低于下限先试最高质量 1.0，再在区间内二分。
  // 返回 status: 'ok' | 'tooLarge' | 'belowMin'，并保留 attempts 供展示/测试。
  function findJpegQuality(encode, opts) {
    opts = opts || {};
    var maxBytes = opts.maxBytes == null ? null : Math.floor(Number(opts.maxBytes));
    var minBytes = Math.max(0, Math.floor(Number(opts.minBytes) || 0));
    var start = opts.startQuality == null ? 0.92 : Number(opts.startQuality);
    var low = opts.minQuality == null ? 0.3 : Number(opts.minQuality);
    var high = opts.maxQuality == null ? 1 : Number(opts.maxQuality);
    var attempts = [];

    function probe(q) {
      var rounded = Math.round(q * 10000) / 10000;
      return Promise.resolve(encode(rounded)).then(function (b) {
        var bytes = b && typeof b === 'object' ? b.size : Number(b);
        if (!isFinite(bytes)) bytes = Infinity;
        attempts.push({ quality: rounded, bytes: bytes });
        return { quality: rounded, bytes: bytes };
      });
    }
    function finish(q, bytes, status) {
      return {
        quality: q,
        bytes: bytes,
        status: status,
        attempts: attempts,
        withinBudget: maxBytes == null ? true : bytes <= maxBytes,
        belowMin: minBytes > 0 && bytes < minBytes
      };
    }
    if (maxBytes == null || !(maxBytes > 0)) {
      return probe(start).then(function (r) {
        return finish(r.quality, r.bytes, (minBytes > 0 && r.bytes < minBytes) ? 'belowMin' : 'ok');
      });
    }
    return Promise.resolve().then(function () {
      if (start > high) start = high;
      if (start < low) start = low;
      return probe(start);
    }).then(function (first) {
      if (first.bytes <= maxBytes) {
        if (!(minBytes > 0) || first.bytes >= minBytes) return finish(first.quality, first.bytes, 'ok');
        return probe(high).then(function (top) {
          if (top.bytes < minBytes) return finish(top.quality, top.bytes, 'belowMin');
          if (top.bytes <= maxBytes) return finish(top.quality, top.bytes, 'ok');
          var lo = first.quality, hi = top.quality;
          var best = { quality: first.quality, bytes: first.bytes };
          var steps = 0;
          return (function loop() {
            if (steps++ >= 8 || hi - lo <= 0.004) {
              return finish(best.quality, best.bytes, (minBytes > 0 && best.bytes < minBytes) ? 'belowMin' : 'ok');
            }
            var mid = (lo + hi) / 2;
            return probe(mid).then(function (r) {
              if (r.bytes <= maxBytes) { lo = mid; best = r; } else { hi = mid; }
              return loop();
            });
          })();
        });
      }
      return probe(low).then(function (bottom) {
        if (bottom.bytes > maxBytes) return finish(bottom.quality, bottom.bytes, 'tooLarge');
        var lo = low, hi = first.quality;
        var best = bottom;
        var steps = 0;
        return (function loop() {
          if (steps++ >= 8 || hi - lo <= 0.004) {
            return finish(best.quality, best.bytes, (minBytes > 0 && best.bytes < minBytes) ? 'belowMin' : 'ok');
          }
          var mid = (lo + hi) / 2;
          return probe(mid).then(function (r) {
            if (r.bytes <= maxBytes) { lo = mid; best = r; } else { hi = mid; }
            return loop();
          });
        })();
      });
    });
  }

  var api = {
    hexToRgb: hexToRgb,
    colorDist: colorDist,
    sampleBackground: sampleBackground,
    replaceBackground: replaceBackground,
    centerCrop: centerCrop,
    SPECS: SPECS,
    KB_MARGIN: KB_MARGIN,
    MAX_OUTPUT_PIXELS: MAX_OUTPUT_PIXELS,
    getSpec: getSpec,
    validateSpecs: validateSpecs,
    sizeBudget: sizeBudget,
    checkJpegSize: checkJpegSize,
    formatKB: formatKB,
    clampPixels: clampPixels,
    planOutput: planOutput,
    buildFileName: buildFileName,
    findJpegQuality: findJpegQuality
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.IdPhotoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
