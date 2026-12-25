# 访问统计接入（GoatCounter，可插拔）

当前状态：**未启用，且本页应保持不启用**。`index.html` 里的 `window.GOATCOUNTER_CODE = "";` 留空时，页面不加载任何外部脚本，也不产生任何统计数据。

**本仓（id-photo-bg）处理人脸照片，经过口径权衡决定保持留空：证件照页零第三方脚本。** 即使注册了 GoatCounter，也不要在此页填入站点代码；UTM 归因在本页因此不可用，这比在人脸页加载第三方脚本更重要。

## 启用步骤（注册后约 1 分钟）

1. 在 https://www.goatcounter.com/ 注册。注册时选的账号名就是站点代码，
   形如 `xxx.goatcounter.com` 里的 `xxx`（四个工具同在 ka-ggg.github.io 下、
   路径不同，共用同一个 GoatCounter 站点即可按路径区分，不用建四个站）。
2. 把 `index.html` 里 `GOATCOUNTER_CODE` 的空字符串改成站点代码，例如
   `window.GOATCOUNTER_CODE = "ka-ggg";`（只填代码，不要把官网给的整段
   `<script>` 贴进来；其余三个工具仓库做同样改动）。
3. 提交并等 GitHub Pages 上线后，自己打开页面一次，到 GoatCounter 后台
   确认出现该路径的访问记录，再开始对外分发。

## 归因口径（已埋好，无需再改链接）

- 页脚互链：`utm_source=<来源工具名>&utm_medium=footer`
- 完成/下载后推荐卡：`utm_source=<来源工具名>&utm_medium=done`
- 不要用 `?from=`，GoatCounter 不认这个参数。

## 说明

- GoatCounter 无 cookie、不存个人数据，只记页面访问，不碰用户文件。
- 广告拦截器会挡掉一部分统计（作者估计约三成），数据只作量级参考。
- 注意：本页处理人脸照片。启用统计会在本页加载 GoatCounter 第三方脚本；
  「照片不上传」仍然成立（脚本只记页面访问），但若不想在人脸页放第三方
  脚本，就保持留空，只在其他工具页启用。
