# DouBridge 2.5D Squishy Starter & Real-Device Preflight Kit

> 一套来自真实上线复盘的 **抖音小站（DouBridge）2.5D Three.js 脆皮捏捏最小骨架 + 真机预检厚门禁（v3）+ 中文字体动态裁剪脚本**。
>
> 由 **AI实战实验室 / 抖音 `@人类被AI驯服实录`** 整理开源（MIT 协议）。本仓只放可复用的底层物理引擎、预检工具与演示占位素材；你可以 3 分钟替换自己的 512×512 透明顶视图与音效，快速做出属于自己的互动作品。

---

## 包含什么（开箱即用）

| 目录 / 文件 | 作用 |
| :--- | :--- |
| `tools/doubridge_preflight_gate.py` | **抖音小站预检厚门禁 v3**（纯 Python 标准库）：拦截禁用 API、DOM 泄漏、敏感词、封面尺寸、字体红线，并专门检测真机 `dy.onTouchStart` / `dy.enterDetail()` 双栈互锁与缺 `screenX/screenY` 兜底。 |
| `tools/subset_cjk_font.py` | **中文字体动态采字裁剪脚本**：自动扫描项目 JS 中实际出现的字符，将 10+ MB 中文字体压成几十到几百 KB 的 `NotoSansSC-Subset.ttf`，彻底消灭豆腐块与超包体积。 |
| `starter_mobile/` | **最小可跑 2.5D Three.js 捏捏骨架**：4-Pass RGBA8 渲染管线 + SPH 软体粘弹形变（`visco_particles.js`）+ Voronoi 脆壳实时碎裂（`voronoi_crust.js`）+ 紧贴腔体二次淋酱复原（`starter_fx.js`）+ 抖音安全区排版（`safe-layout.js`）。 |

---

## 血泪踩出来的 4 条抖音小站真机避坑

1. **Feed 进详情按钮死锁（真机点亮却跳不过去）**：
   - 在同一文件同时绑定 `dy.onTouchStart`（0ms 触发、无 DOM UserActivation，且 Krypton `Touch` 对象仅保证 `screenX/screenY`，`clientX/pageX` 为可选）和 `pointerdown` 并加去重锁，会吞掉可信点击手势；再配上 `.catch(() => {})` 会彻底隐藏失败原因。
   - **解法**：常规竖屏作品直接在 `openplay.json` 写 `"customDetailEntryButton": false` 使用抖音原生「进入详情」按钮，并删净 `dy.enterDetail()`；若确需自定义按钮，只走单栈 `pointerup` 并显式上报错误。
2. **Feed 容器「双击点赞」吞事件**：
   - 连续两次点击间隔 `< 300ms` 且距离 `< 20px` 时，抖音 Feed 容器会将其判为「双击点赞」并吞掉第二次点击（自测中常见 `DPR=1` 失败、`DPR=2` 偶然通过）。
   - **解法**：真实 Feed 交互控制在 **1–2 次轻松点击**；自动化自测 `actions.json` 连续点位间距务必 `>= 80px`。
3. **`1080×1920` 封面在发布页被 `3:4` 居中裁切**：
   - 抖音发布卡片对 `1080×1920` 封面按 **`3:4` 居中裁切**（安全带为 **`y: 240..1680`**），把大字标题塞在顶部 `y < 240` 会被直接拦腰切半。
   - **解法**：主视觉居中放进 `3:4` 安全区；由于卡片下方平台已自带标题栏，**纯主体无字微距封面**往往比硬贴大字更稳、更耐看。
4. **Three.js 移动端渲染与打包红线**：
   - RenderTarget 锁死 `RGBAFormat` + `UnsignedByteType` + `samples: 0` + `generateMipmaps: false`，避免移动端 WebGL 扩展不兼容。
   - 切勿对平滑透明渐变光晕做低色数（如 192 色）强行量化，否则会产生明显灰阶色带。

---

## 快速上手（3 分钟跑起来）

### 1. 安装官方 CLI 并补齐本地 SDK（本仓不二次分发官方 SDK）
由于版权合规原因，本仓库未包含字节官方 `douyin-interact-bridge-sdk.js`。请通过抖音小站官方 CLI 初始化一次空模板，将生成的 `douyin-interact-bridge-sdk.js` 复制到 `starter_mobile/` 根目录即可。

### 2. 运行预检厚门禁（打包前必跑）
```bash
# Three.js / CSS 像素 DPR 缩放 HUD 项目（推荐传 --min-font 8）
python tools/doubridge_preflight_gate.py starter_mobile --min-font 8

# 纯 1080x1920 Canvas 2D 项目（默认强制字号 >= 28）
python tools/doubridge_preflight_gate.py /path/to/your_canvas2d_mobile
```

### 3. 3 分钟换成你的素材
- 替换 `starter_mobile/assets/skus/demo_cookie.png`（512×512 透明顶视图）并修改 `starter_mobile/shared/skus.js` 的配色与形变参数。
- 替换 `starter_mobile/assets/audio/crack.mp3` 和 `squish.mp3` 为你的真实录音声效。
- 改完中文文案后，重新跑一次字体裁剪避免缺字：
```bash
pip install fonttools
python tools/subset_cjk_font.py \
  --font /path/to/SourceHanSansCN-Bold.ttf \
  --src starter_mobile \
  --out starter_mobile/fonts/NotoSansSC-Subset.ttf
```

### 4. 官方 CLI 自检、预览与打包
```bash
douyin-interact-bridge-cli check starter_mobile
douyin-interact-bridge-cli pack starter_mobile -o dist/starter_mobile.zip
douyin-interact-bridge-cli preview dist/starter_mobile.zip
```

---

## 协议与致谢
- 本仓库代码与工具采用 **MIT License**。
- 第三方前端库遵循各自原始协议（见 `starter_mobile/licenses/` 与 `starter_mobile/fonts/OFL-NotoSansSC.txt`）：Three.js (MIT)、d3-delaunay (ISC)、earcut (ISC)、Noto Sans SC / Source Han Sans (SIL OFL 1.1)。
- 欢迎关注抖音 **`@人类被AI驯服实录`** 体验基于同款引擎进阶打造的完整互动作品与更多 AI 实战排雷。
