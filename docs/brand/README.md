# Postfly 品牌标识

Postfly 的标志叫「卷页隧道」：P 的竖笔是平放的书页，右侧弧线是被翻起、又卷回来的那一页；从书的底部看过去，卷起的书页围成一条 P 形隧道。外侧是书页正面（深苔原绿），卷过来后露出背面（浅绿），收尾处留一道缝，表示书页没有合上、还能继续翻。

图形只用直线和圆弧：左上角保留纸张的直角，右侧是半径相同的圆弧，笔画粗细一致。颜色来自设计系统（[design-system.md](../design/design-system.md)）。

## 文件

`svg/` 下是母版，其他尺寸都由它们生成。

| 文件                                    | 用途                                                     |
| --------------------------------------- | -------------------------------------------------------- |
| `mark-light.svg` / `mark-dark.svg`      | 标准标志，分别用于晨光（浅色）和夜空（深色）背景         |
| `mark-simple-light.svg` / `-dark.svg`   | 简化标志，去掉隧道内壁；32 px 以下、刺绣、单色印刷时使用 |
| `mark-mono.svg`                         | 单色剪影：菜单栏、通知栏、Android 主题图标、压印         |
| `mark-current-color.svg`                | 跟随文字颜色的标志，代码里的 `Icons.Logo` 用的就是它     |
| `wordmark-*.svg`                        | 字标 postfly，Inter Bold 转曲线，字距 -0.04em            |
| `lockup-horizontal-light.svg` / `-dark` | 横版组合：标志 + 字标                                    |

## 颜色

| 部位         | 晨光（Light）         | 夜空（Dark） |
| ------------ | --------------------- | ------------ |
| 书页正面     | `#56673A`             | `#B4C38C`    |
| 书页背面     | `#A9B884`             | `#56673A`    |
| 字标         | `#1A1C18`             | `#F3F2EC`    |
| 图标底板渐变 | `#FAF9F4` → `#DCE4C6` | —            |

## 使用规则

- 四周留白不小于标志高度的 1/4。
- 最小尺寸：标准标志 24 px，简化标志 16 px，横版组合宽 96 px。
- 不拉伸、不旋转、不加描边或额外阴影；不要把正反两面的颜色互换。
- 标语（待确认）：主标语「收得进，理得清，发得出。」，副标语「让每一份素材都飞出去。」。

## 五端图标

运行 `pnpm brand:icons`（[generate-icons.mjs](../../scripts/brand/generate-icons.mjs)）会重新生成下列文件。本机 Chromium 与仓库 Playwright 版本不一致时，用 `CHROMIUM_PATH=<chromium 路径> pnpm brand:icons`。

| 平台       | 文件                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web        | `apps/web/public/` 下的 `favicon.ico`、`favicon.svg`（随系统明暗切换）、`favicon-16x16.png`、`favicon-32x32.png`、`apple-touch-icon.png`、`android-chrome-*.png`、`maskable-512x512.png`、`site.webmanifest` |
| Desktop    | `apps/desktop/build-resources/icon.png`（1024，macOS 圆角底板）、`icon.icns`、`icon.ico`；`apps/desktop/public/favicon.ico`                                                                                  |
| Mobile     | `apps/mobile/public/images/icon/ios.png`（全出血）、`android/adaptive.png`（66% 安全区）与 `monochrome.png`、`splash/splash.png` 与 `splash-dark.png`                                                        |
| 浏览器插件 | `apps/extension/src/assets/icon.png`，构建时由 WXT auto-icons 生成 16/32/48/96/128                                                                                                                           |

Android 自适应图标背景色 `#E4E9D5`、启动页背景色（晨光 `#EEEDE8`、夜空 `#0A0B0A`）写在 `apps/mobile/app.config.ts`。
