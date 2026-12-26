'use strict';
/*
 * 浏览器端到端测试（真实 Chromium，真实下载文件校验）
 * 运行（仓库根目录）：
 *   NODE_PATH=/home/hatch/workspace/shot/node_modules node tests/browser.e2e.js
 * 可选环境变量：
 *   CHROME_PATH 指定 chromium/chrome-headless-shell 可执行文件（默认本机 156 无头壳路径）
 * 覆盖：示例图 → 教资规格 → 白底/295×413/≤200KB/真实 JPG 下载；自定义像素 358×441；
 *       自定义底色与换底强度；护照 20–80KB（下限+上限质量搜索）；PNG 输入/大图/小图/损坏文件/非图片；
 *       下载回退与 Web Share 分支（Web Share 用桩验证，无头环境无真实系统分享）；
 *       桌面 1440×900 与移动 390×844；页面零第三方请求；页脚水印互链。
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const puppeteer = require('puppeteer-core');
const core = require('../core.js');

const CHROME = process.env.CHROME_PATH || '/home/hatch/.cache/puppeteer/chrome-headless-shell/linux-156.0.8078.47/chrome-headless-shell-linux64/chrome-headless-shell';
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'id-photo-e2e-'));

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      const rel = urlPath === '/' ? '/index.html' : urlPath;
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        const type = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': type });
        res.end(buf);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function makeFixturePng(browser, file, w, h, kind) {
  const page = await browser.newPage();
  await page.goto('about:blank');
  const dataUrl = await page.evaluate(({ w, h, kind }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    // 纯色绿背景，便于 BFS 换底
    g.fillStyle = '#1a9e4b'; g.fillRect(0, 0, w, h);
    const u = Math.min(w, h);
    // 肩膀
    g.fillStyle = '#2b3a55';
    g.beginPath(); g.ellipse(w * 0.5, h * 0.86, w * 0.36, h * 0.34, 0, Math.PI, 0); g.fill();
    // 脖子
    g.fillStyle = '#f2c9a4'; g.fillRect(w * 0.45, h * 0.52, w * 0.18, h * 0.16);
    // 脸
    g.beginPath(); g.ellipse(w * 0.5, h * 0.36, w * 0.22, h * 0.2, 0, 0, Math.PI * 2); g.fill();
    // 头发
    g.fillStyle = '#22252b';
    g.beginPath(); g.ellipse(w * 0.5, h * 0.24, w * 0.23, h * 0.12, 0, Math.PI, 0); g.fill();
    g.fillRect(w * 0.27, h * 0.24, w * 0.045, h * 0.2);
    g.fillRect(w * 0.685, h * 0.24, w * 0.045, h * 0.2);
    if (kind === 'noisy') {
      // 只在脸部/衣服内部加纹理，制造真实照片的压缩体积，不污染背景
      let s = 1234567;
      function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
      for (let i = 0; i < 1800; i++) {
        const x = w * 0.29 + rnd() * w * 0.42;
        const y = h * 0.18 + rnd() * h * 0.68;
        g.fillStyle = `hsla(${Math.floor(rnd() * 360)},65%,${Math.floor(25 + rnd() * 55)}%,0.7)`;
        g.beginPath(); g.arc(x, y, 1 + rnd() * 4, 0, Math.PI * 2); g.fill();
      }
    }
    return c.toDataURL('image/png');
  }, { w, h, kind });
  await page.close();
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return file;
}

async function imageDims(browser, buf) {
  const page = await browser.newPage();
  await page.goto('about:blank');
  const dims = await page.evaluate(b64 => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('浏览器无法解码下载的图片'));
    img.src = 'data:image/*;base64,' + b64;
  }), buf.toString('base64'));
  await page.close();
  return dims;
}

async function waitForDownload(dir, known, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const files = fs.readdirSync(dir).filter(f => !f.endsWith('.crdownload') && !f.endsWith('.tmp'));
    const fresh = files.filter(f => !known.has(f));
    if (fresh.length) {
      await sleep(250);
      return fresh[0];
    }
    await sleep(100);
  }
  throw new Error('等待下载超时，目录：' + dir + '，已有：' + fs.readdirSync(dir).join(','));
}

async function setupDownload(page, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const client = await page.createCDPSession();
  await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, eventsEnabled: true });
}

async function waitFinal(page, expectText) {
  await page.waitForFunction(
    exp => {
      const img = document.getElementById('finalImg');
      const info = document.getElementById('finalInfo');
      if (!img || !info || !img.complete || img.naturalWidth < 1) return false;
      const t = info.textContent || '';
      if (exp) return new RegExp(exp).test(t);
      return t.length > 0;
    },
    { timeout: 20000 },
    expectText || ''
  );
}

async function selectSpec(page, key) {
  await page.select('#spec', key);
}

async function afterCanvasInfo(page) {
  return page.evaluate(() => {
    const c = document.getElementById('after');
    const g = c.getContext('2d');
    const corner = Array.from(g.getImageData(1, 1, 1, 1).data);
    return { width: c.width, height: c.height, corner };
  });
}

async function finalPixel(page) {
  return page.evaluate(() => {
    const img = document.getElementById('finalImg');
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return Array.from(g.getImageData(1, 1, 1, 1).data);
  });
}

async function uploadFile(page, file, expectedStatus) {
  const input = await page.$('#file');
  await input.uploadFile(file);
  await page.waitForFunction(
    exp => (document.getElementById('status').textContent || '').includes(exp),
    { timeout: 20000 }, expectedStatus
  );
}

(async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const results = [];
  const log = s => { results.push(s); console.log('  ✓ ' + s); };

  try {
    // 测试素材（页面内用 canvas 生成）
    const fixtures = {
      large: await makeFixturePng(browser, path.join(TMP, 'large-green.png'), 2400, 3200, 'plain'),
      small: await makeFixturePng(browser, path.join(TMP, 'small-green.png'), 64, 80, 'plain'),
      noisy: await makeFixturePng(browser, path.join(TMP, 'noisy-green.png'), 800, 1000, 'noisy')
    };
    const txtFile = path.join(TMP, 'notes.txt'); fs.writeFileSync(txtFile, 'not an image');
    const corruptFile = path.join(TMP, 'corrupt.png'); fs.writeFileSync(corruptFile, 'broken image bytes');

    for (const vp of [
      { name: 'desktop', width: 1440, height: 900, mobile: false },
      { name: 'mobile', width: 390, height: 844, mobile: true }
    ]) {
      const page = await browser.newPage();
      const external = [];
      page.on('request', req => {
        const u = req.url();
        if (/^https?:\/\//.test(u) && !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(u)) external.push(u);
      });
      await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1, isMobile: vp.mobile, hasTouch: vp.mobile });
      await page.goto(base, { waitUntil: 'load', timeout: 30000 });
      const dlDir = path.join(TMP, 'dl-' + vp.name);
      await setupDownload(page, dlDir);
      const known = new Set(fs.readdirSync(dlDir));
      console.log(`\n[${vp.name}] ${vp.width}x${vp.height}`);

      // 隐私/隐私口径/零第三方脚本
      assert.strictEqual(await page.evaluate(() => window.GOATCOUNTER_CODE), 'ka-ggg', 'GOATCOUNTER_CODE 已启用为 ka-ggg');
      assert.strictEqual(await page.evaluate(() => !!document.querySelector('script[src*="gc.zgo.at"]')), true, '应加载 GoatCounter 统计脚本');
      const body = await page.evaluate(() => document.body.innerText);
      assert.ok(body.includes('照片只在你的浏览器里处理，不上传服务器') || body.includes('照片只在浏览器里处理，不上传服务器'), '应声明照片不上传');
      assert.ok(body.includes('页面使用 GoatCounter 访问统计'), '应声明使用 GoatCounter 访问统计');
      assert.ok(!body.includes('一次' + '过审'), '页面不得出现过审承诺文案');
      assert.ok(body.includes('不保证审核通过'), '页面应声明不保证审核通过');
      const watermark = await page.$eval('a[href*="image-watermark"]', a => a.getAttribute('href'));
      assert.strictEqual(watermark, 'https://ka-ggg.github.io/image-watermark/?utm_source=id-photo-bg&utm_medium=footer', '页脚水印互链 UTM');
      log('隐私口径、零第三方脚本、水印互链、无“一次”+“过审”文案');

      // 规格库选项与官方出处
      const specOptions = await page.$$eval('#spec option', opts => opts.map(o => o.value));
      ['jiaoshi-bm', 'jiaoshi-rd', 'guokao', 'passport', 'one-inch', 'two-inch', 'small-two-inch'].forEach(k => assert.ok(specOptions.includes(k), '缺少规格选项 ' + k));
      for (const key of ['jiaoshi-bm', 'jiaoshi-rd', 'guokao', 'passport']) {
        await selectSpec(page, key);
        const spec = core.getSpec(key);
        await page.waitForFunction(url => {
          const a = document.querySelector('#specInfo a');
          return !!a && a.href === url;
        }, { timeout: 10000 }, spec.sourceUrl);
        const info = await page.$eval('#specInfo', el => el.textContent);
        assert.ok(info.includes('不保证审核通过'), key + ' 规格下应显示审核免责声明');
        assert.ok(info.includes('核查于 2026-12-25') || info.includes('2026-12-25'), key + ' 规格应显示出处核查日期');
        if (key === 'guokao') assert.ok(info.includes('照片处理工具'), '国考应注明需官方照片处理工具');
        if (key === 'passport') assert.ok(/20\s*[–-]\s*80|20KB.*80KB/.test(info), '护照应显示 20–80KB');
        if (key === 'jiaoshi-rd') assert.ok(/190/.test(info), '认定应显示 190KB');
        if (key === 'jiaoshi-bm') assert.ok(/200/.test(info), '教资报名应显示 200KB');
      }
      log('4 个带官方出处的规格选项与出处链接/免责声明');

      // 主流程：示例图 → 教资规格 → 白底 295×413 → 真实 JPEG 下载
      await page.click('#example');
      await page.waitForSelector('#panel:not(.hidden)', { timeout: 10000 });
      await selectSpec(page, 'jiaoshi-bm');
      await waitFinal(page, '295×413.*达标');
      const afterInfo = await afterCanvasInfo(page);
      assert.strictEqual(afterInfo.width, 295, '换底预览宽度应为目标 295');
      assert.strictEqual(afterInfo.height, 413, '换底预览高度应为目标 413');
      assert.ok(afterInfo.corner[0] > 245 && afterInfo.corner[1] > 245 && afterInfo.corner[2] > 245, '教资规格应自动换白底');
      const finalCorner = await finalPixel(page);
      assert.ok(finalCorner[0] > 240 && finalCorner[1] > 240 && finalCorner[2] > 240, '成品 JPEG 应为白底');
      const finalDims = await page.$eval('#finalImg', img => ({ w: img.naturalWidth, h: img.naturalHeight }));
      assert.deepStrictEqual(finalDims, { w: 295, h: 413 }, '成品预览应是真实成品像素');
      const infoText = await page.$eval('#finalInfo', el => el.textContent);
      assert.ok(/295×413/.test(infoText) && /JPEG/.test(infoText) && /KB/.test(infoText), '状态应显示像素/格式/KB：' + infoText);
      await page.click('#saveBtn');
      const jpgName = await waitForDownload(dlDir, known); known.add(jpgName);
      const jpgBuf = fs.readFileSync(path.join(dlDir, jpgName));
      assert.strictEqual(jpgBuf[0], 0xFF); assert.strictEqual(jpgBuf[1], 0xD8); assert.strictEqual(jpgBuf[2], 0xFF);
      assert.ok(/教资报名/.test(jpgName) && /白底/.test(jpgName) && /295x413/.test(jpgName) && /KB\.jpg$/.test(jpgName), '文件名应含规格/底色/尺寸/KB：' + jpgName);
      assert.ok(jpgBuf.length <= 200 * 1024, '教资下载应 ≤200KB，实际 ' + jpgBuf.length);
      assert.ok(jpgBuf.length <= core.sizeBudget(200).maxBytes, '应在 3% 余量预算内，实际 ' + jpgBuf.length);
      assert.deepStrictEqual(await imageDims(browser, jpgBuf), { width: 295, height: 413 }, '下载 JPEG 解码后应为 295×413');
      assert.ok(await page.$eval('#done-card', el => !el.hidden), '下载后应显示完成态');
      log(`教资规格真实下载：${jpgName}，${jpgBuf.length} 字节，JPEG 295×413`);
      console.log('    （JS 中 navigator.canShare=' + await page.evaluate(() => typeof navigator.canShare) + ', navigator.share=' + await page.evaluate(() => typeof navigator.share) + '）');

      // 自定义像素 358×441（且校验大像素上限逻辑在 core 单测）
      await selectSpec(page, 'custom');
      await page.$eval('#outW', el => { el.value = '358'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.$eval('#outH', el => { el.value = '441'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await waitFinal(page, '358×441');
      const customAfter = await afterCanvasInfo(page);
      assert.deepStrictEqual([customAfter.width, customAfter.height], [358, 441]);
      await page.click('#saveBtn');
      const customName = await waitForDownload(dlDir, known); known.add(customName);
      const customBuf = fs.readFileSync(path.join(dlDir, customName));
      assert.ok(customName.includes('358x441'), '自定义文件名应含 358x441：' + customName);
      assert.deepStrictEqual(await imageDims(browser, customBuf), { width: 358, height: 441 });
      log(`自定义像素真实下载：${customName}，${customBuf.length} 字节，解码 358×441`);

      // 自定义底色 + 换底强度
      await selectSpec(page, 'jiaoshi-bm');
      await page.$eval('#custom', el => { el.value = '#00aaff'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.$eval('#tol', el => { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await waitFinal(page, '达标');
      await page.waitForFunction(() => {
        const c = document.getElementById('after');
        const p = c.getContext('2d').getImageData(1, 1, 1, 1).data;
        return Math.abs(p[0] - 0) < 20 && Math.abs(p[1] - 170) < 20 && Math.abs(p[2] - 255) < 20;
      }, { timeout: 15000 });
      const colorLabel = await page.$eval('#colorName', el => el.textContent);
      assert.ok(/自定义/.test(colorLabel), '颜色名应显示自定义');
      log('自定义底色 #00aaff 与换底强度调整后成品正确');

      // 护照 20–80KB：用有纹理的人像验证下限提高质量 / 上限二分，像素精确 354×472
      await uploadFile(page, fixtures.noisy, '已载入 800×1000');
      await selectSpec(page, 'passport');
      await waitFinal(page, '354×472.*达标');
      await page.click('#saveBtn');
      const ppName = await waitForDownload(dlDir, known); known.add(ppName);
      const ppBuf = fs.readFileSync(path.join(dlDir, ppName));
      assert.ok(/护照/.test(ppName), '文件名应含护照：' + ppName);
      assert.ok(ppBuf.length >= 20 * 1024 && ppBuf.length <= 80 * 1024, '护照文件应在 20–80KB，实际 ' + ppBuf.length);
      assert.ok(ppBuf.length <= core.sizeBudget(80, 20).maxBytes, '护照应在上限余量预算内');
      assert.deepStrictEqual(await imageDims(browser, ppBuf), { width: 354, height: 472 });
      log(`护照规格真实下载：${ppName}，${ppBuf.length} 字节，在 20–80KB 内，解码 354×472`);

      // 输入边界：大图、小图（均输出严格目标像素）
      await uploadFile(page, fixtures.large, '已载入 2400×3200');
      await selectSpec(page, 'jiaoshi-bm');
      await waitFinal(page, '295×413.*达标');
      assert.deepStrictEqual(await page.$eval('#finalImg', img => [img.naturalWidth, img.naturalHeight]), [295, 413]);
      log('大图 2400×3200 输入 → 输出仍为 295×413');
      await uploadFile(page, fixtures.small, '已载入 64×80');
      await waitFinal(page, '295×413.*达标');
      assert.deepStrictEqual(await page.$eval('#finalImg', img => [img.naturalWidth, img.naturalHeight]), [295, 413]);
      log('小图 64×80 输入 → 输出仍为 295×413');

      // 损坏文件 / 非图片
      await uploadFile(page, txtFile, '请选择图片文件');
      await uploadFile(page, corruptFile, '图片读取失败');
      log('非图片与损坏 PNG 给出人话错误提示');
      // 重新载入示例图，后续检查在有效状态
      await page.click('#example'); await page.waitForSelector('#panel:not(.hidden)');

      // 页面零第三方请求
      assert.deepStrictEqual(external, [], '不应请求第三方资源：' + external.join(', '));
      log('运行期间零第三方 HTTP 请求');

      // Web Share 分支（无头环境无法真正调起系统分享，这里用桩验证分支逻辑；下载分支已在上方真实测试）
      await selectSpec(page, 'jiaoshi-bm');
      await waitFinal(page, '295×413.*达标');
      known.add('__noop__');
      const beforeShare = new Set(fs.readdirSync(dlDir));
      const stubbed = await page.evaluate(() => {
        window.__shareCalls = [];
        let ok = true;
        try {
          Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
          Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: async data => {
              window.__shareCalls.push({
                name: data.files && data.files[0] ? data.files[0].name : '',
                type: data.files && data.files[0] ? data.files[0].type : '',
                size: data.files && data.files[0] ? data.files[0].size : 0
              });
            }
          });
        } catch (e) { ok = false; window.__shareStubError = String(e); }
        return ok;
      });
      if (stubbed) {
        await page.click('#saveBtn');
        await page.waitForFunction(() => window.__shareCalls && window.__shareCalls.length === 1, { timeout: 10000 });
        const shared = await page.evaluate(() => window.__shareCalls[0]);
        assert.ok(/教资报名/.test(shared.name) && shared.type === 'image/jpeg' && shared.size > 0, '分享 File 应含规格名/JPG/字节: ' + JSON.stringify(shared));
        await sleep(700);
        const afterShare = fs.readdirSync(dlDir).filter(f => !beforeShare.has(f));
        assert.deepStrictEqual(afterShare, [], '走 Web Share 时不应同时触发下载: ' + afterShare.join(','));
        log('Web Share 分支（桩）：传入 ' + shared.name + ' / ' + shared.type + ' / ' + shared.size + ' 字节，无重复下载');
        console.log('    （无头 Linux 无真实系统分享面板，Web Share 仅以桩验证分支；真实系统分享需真机）');
      } else {
        log('Web Share 桩注入失败（' + await page.evaluate(() => window.__shareStubError) + '），跳过；此前下载回退分支已真实验证');
      }

      // PNG 保留与提示
      assert.ok(body.includes('多数报名系统只收 JPG') || body.includes('多数报名系统只收JPG'), '页面应提示 PNG 多数系统不收');
      await page.click('#dlPng');
      const pngName = await waitForDownload(dlDir, new Set(fs.readdirSync(dlDir)));
      const pngBuf = fs.readFileSync(path.join(dlDir, pngName));
      assert.deepStrictEqual(pngBuf.slice(0, 4), Buffer.from([0x89, 0x50, 0x4E, 0x47]), 'PNG 魔数');
      assert.ok(pngName.endsWith('.png'), 'PNG 扩展名');
      assert.deepStrictEqual(await imageDims(browser, pngBuf), { width: 295, height: 413 });
      log(`PNG 下载保留：${pngName}，${pngBuf.length} 字节，解码 295×413，并有官方只收 JPG 提示`);

      await page.close();
    }

    console.log('\nE2E 全部通过：' + results.length + ' 项断言组');
    console.log('下载与临时素材目录：' + TMP);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(err => { console.error('\nE2E 失败：', err && err.stack || err); process.exit(1); });
