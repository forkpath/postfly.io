# Postfly 品牌标识

Postfly 的标志叫「管道环」，在 8x × 12x 的网格上构造，只用竖直线、水平线和整圆：

- 一条 12x 的竖线是书页的边，也是 P 的竖笔；顶边 4x 保留纸张的直角。
- 四个圆半径依次为 4x、3x、2x、1x，圆心都在 y = 4x 的水平线上，全部内切于竖笔上的同一点 T(0, 4x)。
- 圆与圆之间的空隙在 T 点为零、在右侧最宽，形成透视：像从书的底部望进卷起的书页，也像冲浪时从管浪里看出去。
- 填充版用明暗表现深度：外轮廓（书页外侧）最亮，越往里越暗，最里面的 1x 圆是隧道尽头的光。
- 圆角规则：所有圆角都等于最小的 1x 圆。左上角、竖笔与碗底相接的内角都是 r1x；竖笔宽 2x，底端两个 r1x 合成半圆。线框版只在左上角加 r1x。

字标 postfly 不使用现成字体，而是在同一套网格上逐字绘制的单线字：x 高 5、升部 7.5、降部 2.6，笔画统一 0.8，只由直线、整圆和整椭圆构成。p 的碗不封口（书页没有粘死）；t 与 f 共用一根横笔；f 的顶钩朝向 l；t 与 l 用同样的底钩；y 的右笔下降后向左回钩。

构造图和推导过程见品牌画布的「第五轮 · 网格几何」页。颜色来自设计系统（[design-system.md](../design/design-system.md)）。

## 文件

`svg/` 下的母版全部由 `pnpm brand:icons` 生成，不要手改；几何和颜色只在 [generate-icons.mjs](../../scripts/brand/generate-icons.mjs) 里维护。

| 文件                                         | 用途                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------- |
| `mark-light.svg` / `mark-dark.svg`           | 标准标志（填充版），分别用于晨光（浅色）和夜空（深色）背景、App 图标 |
| `mark-line-light.svg` / `mark-line-dark.svg` | 线框版，用于大尺寸展示、印刷、构造说明                               |
| `mark-line-simple.svg`                       | 线框简化版（只留 4x、2x 两个圆，笔画加粗），32 px 以下的线框场景     |
| `mark-mono.svg`                              | 单色剪影（挖去 3x 圆、留出 1x 圆），菜单栏、Android 主题图标、压印   |
| `mark-current-color.svg`                     | 跟随文字颜色的线框版，代码里的 `Icons.Logo` 用的就是它               |
| `wordmark-*.svg`                             | 定制字标 postfly（单线描边，笔画 0.8）                               |
| `lockup-horizontal-light.svg` / `-dark`      | 横版组合：升部顶线对齐标志顶边，基线对齐碗部下沿，间距 2x            |

## 颜色

| 部位            | 晨光（Light）                                          | 夜空（Dark） |
| --------------- | ------------------------------------------------------ | ------------ |
| 外轮廓          | `#56673A`                                              | `#B4C38C`    |
| 3x 圆           | `#7C8E58`                                              | `#7C8E58`    |
| 2x 圆（最深处） | `#2B3420`                                              | `#2B3420`    |
| 1x 圆（光）     | `#E4EAD2`                                              | `#F3F2EC`    |
| 线框、字标      | `#1A1C18`                                              | `#F3F2EC`    |
| 图标底板渐变    | `#46552F` → `#1C2313`（深苔底）                        | —            |
| 图标内标志      | 外 `#C4D19C`、3x `#8FA06A`、2x `#3A4728`、光 `#F6F7EC` | —            |

## 使用规则

- 四周留白不小于 2x（标志高度的 1/6）。
- 最小尺寸：填充版 16 px，线框版 32 px（更小用 `mark-line-simple.svg`），横版组合宽 96 px。
- 不拉伸、不旋转、不改圆的大小和切点，圆角只用 r1x；不要调换明暗层的顺序。
- 字标不要用任何字体重新排出，只用母版。
- 标语（待确认）：主标语「收得进，理得清，发得出。」，副标语「让每一份素材都飞出去。」。

## 五端图标

运行 `pnpm brand:icons`（[generate-icons.mjs](../../scripts/brand/generate-icons.mjs)）会重新生成下列文件。本机 Chromium 与仓库 Playwright 版本不一致时，用 `CHROMIUM_PATH=<chromium 路径> pnpm brand:icons`。

| 平台       | 文件                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web        | `apps/web/public/` 下的 `favicon.ico`、`favicon.svg`（随系统明暗切换）、`favicon-16x16.png`、`favicon-32x32.png`、`apple-touch-icon.png`、`android-chrome-*.png`、`maskable-512x512.png`、`site.webmanifest` |
| Desktop    | `apps/desktop/build-resources/icon.png`（1024，macOS 圆角底板）、`icon.icns`、`icon.ico`；`apps/desktop/public/favicon.ico`                                                                                  |
| Mobile     | `apps/mobile/public/images/icon/ios.png`（全出血）、`android/adaptive.png`（66% 安全区）与 `monochrome.png`、`splash/splash.png` 与 `splash-dark.png`                                                        |
| 浏览器插件 | `apps/extension/src/assets/icon.png`，构建时由 WXT auto-icons 生成 16/32/48/96/128                                                                                                                           |

Android 自适应图标背景色 `#313C21`、启动页背景色（晨光 `#EEEDE8`、夜空 `#0A0B0A`）写在 `apps/mobile/app.config.ts`。
