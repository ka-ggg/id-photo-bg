# 证件照换底色

免费在线证件照换底色小工具：白底、蓝底、红底一键互换，可裁成一寸 / 二寸 / 小二寸标准尺寸。

**在线使用：https://ka-ggg.github.io/id-photo-bg/**

## 特点

- 纯浏览器本地处理，照片不上传服务器，免注册打开即用
- 从图片边缘做连通区域识别：只换与边缘连通的背景，人物内部的浅色衣服不会被误换；边缘羽化过渡
- 自动识别背景色，也可点击原图背景处手动取色；换底强度可调
- 零依赖原生 JS，单页即可运行

## 适用范围

适合纯色背景的证件照（白墙、蓝幕布等）。背景有花纹、景物或阴影很重时效果有限——它不是 AI 抠图，胜在快、免费、隐私好。

## 本地运行

直接用浏览器打开 `index.html` 即可。核心算法在 `core.js`，自测：`node tests/core.test.js`。

## 作者说明

作者是一名高二在读学生，负责提需求与验收；本工具主要由 AI（Muse）协助完成，在此致谢。同系列还有[表格清洗](https://ka-ggg.github.io/table-cleaner/)与[表格拆分/合并](https://ka-ggg.github.io/table-split-merge/)。

MIT License

## 同系列微工具

- [表格清洗](https://ka-ggg.github.io/table-cleaner/)
- [表格拆分/合并](https://ka-ggg.github.io/table-split-merge/)
- [图片压缩/格式转换](https://ka-ggg.github.io/image-compress/)
