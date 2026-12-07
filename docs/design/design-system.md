# Postfly 设计系统：液态玻璃 · 苔原绿

> 2026-12-05 确认。样稿见 Design 画布「Postfly 视觉风格样稿」中的「液态玻璃 · 五端明暗」与「主题色」页。

## 设计原则

- **内容在最底层，界面是漂浮的玻璃。** 页面底色是带主题色晕染的「墙纸」，侧栏、卡片、弹窗都是半透明磨砂玻璃叠在上面。
- **稳重、有秩序，但留有可能。** 品牌色是取自大地的苔原绿，避开高饱和的橙、青、红、蓝、紫。
- **明暗同构。** 亮色（晨光）与暗色（夜空）共用一套材质、圆角和层级，只有透明度与投影强度不同。
- **控件胶囊化，圆角同心递减。** 外层越大、内层越小，嵌套时视觉上同心。

## 颜色

只有一套配色，不支持切换主题色。全部颜色在 `libs/ui-core/src/styles/themes/theme.ts` 中以 OKLCH 定义，构建脚本生成 `variables.css`。

| token                | 亮色      | 暗色      | 用途                                     |
| -------------------- | --------- | --------- | ---------------------------------------- |
| `primary`            | `#56673A` | `#B4C38C` | 苔原绿。主按钮、选中、开关、进度、焦点环 |
| `primary-foreground` | `#FFFFFF` | `#1A2010` | primary 填充上的文字                     |

中性色是暖灰：

| token        | 亮色                           | 暗色               |
| ------------ | ------------------------------ | ------------------ |
| `background` | `#EEEDE8` 暖纸色               | `#0A0B0A` 近黑夜色 |
| `foreground` | `#1A1C18`                      | `#F3F2EC`          |
| `card`       | 白 50% 玻璃                    | 白 6% 玻璃         |
| `popover`    | 白 74% 玻璃                    | 深灰 72% 玻璃      |
| `wall-1..3`  | 苔原绿派生的三块色晕，用于墙纸 | 同左，更暗         |

所有组件只用语义 token（`bg-primary`、`text-muted-foreground`、`border-border` …），不要写死色值。

## 玻璃材质

材质 token 定义在 `libs/ui-core/src/styles/themes/glass.css`，与主题色无关，只随明暗变化。

| 材质              | 用途                          | Web 工具类               | RN                              |
| ----------------- | ----------------------------- | ------------------------ | ------------------------------- |
| 墙纸              | 页面底色                      | `wallpaper`（body 默认） | `bg-background`                 |
| 面板 glass        | 侧栏、卡片、窗口              | `glass`                  | `<GlassView>`                   |
| 浮层 glass-strong | 弹窗、菜单、下拉、Sheet       | `glass-strong`           | `<GlassView material="strong">` |
| 细玻璃 glass-thin | 列表项、内层、次级按钮        | `glass-thin`             | `<GlassView material="thin">`   |
| 媒体上的玻璃      | 叠在图片/视频上的标签、播放条 | `glass-on-media`         | `<GlassView>` + 深色底          |

- 磨砂：`blur-glass` 30px、`glass-saturate` 180%，细玻璃 `blur-glass-sm` 18px。
- 描边：1px 白色半透明描边 `--glass-border`，顶部 1px 内高光 `--glass-highlight`。
- 投影：`shadow-glass`（面板）、`shadow-glass-float`（浮层），主按钮额外有 `shadow-primary-glow`（仅 Web）。
- React Native 没有 `backdrop-filter`，用 `expo-blur` 的 `BlurView` 做磨砂，`GlassView` 已封装（`@libs/ui-native`）。iOS 26 之后可以换成系统原生玻璃。

## 圆角

圆角直接定义为 `--radius-*`，Tailwind 圆角映射：

| 类名           | 值   | 用途                               |
| -------------- | ---- | ---------------------------------- |
| `rounded-xl`   | 28px | 窗口、对话框                       |
| `rounded-lg`   | 20px | 卡片、面板                         |
| `rounded-md`   | 14px | 内层、菜单                         |
| `rounded-sm`   | 10px | 小块、缩略图                       |
| `rounded-full` | 胶囊 | 按钮、输入框、分段控件、标签、开关 |

## 字体

- 无衬线：Inter + 思源黑体（Noto Sans SC），回退到 PingFang SC / Microsoft YaHei / 系统字体。
  - Web / Desktop / 插件：`@fontsource-variable/inter` 自托管，中文走系统字体。
  - 移动端：`@expo-google-fonts/inter`，中文走系统字体。
- 等宽：Geist Mono（时间码、数值），Web 端用 `@fontsource-variable/geist-mono` 自托管。
- 标题字距 `tracking-tight`（约 -2.5%），正文 14–15px，行高 1.6–1.75。

## 组件约定

- **Button**：胶囊形，`font-semibold`。`default` 用主题色底和柔光投影；`outline` 是细玻璃；尺寸 `sm` 32px、`default` 40px、`lg` 48px。
- **Input / Select trigger**：胶囊形，`bg-muted` 填充，无阴影。
- **Card**：`glass`，圆角 20px。
- **Popover / DropdownMenu / Select content / Dialog / Sheet**：`glass-strong`。
- **Tabs**：胶囊分段控件，选中项是更亮的玻璃块。
- **Switch**：主题色轨道 + 白色圆钮。
- **Badge**：新增 `glass`、`media` 变体；`success` 改为浅底深字。

## 与 Claude 设计系统一一对应

设计系统「Postfly 设计系统 · 液态玻璃 + 苔原绿」（Claude Design System）中的 token 名就是仓库里的 CSS 变量名和 Tailwind 工具类名，规则见 `libs/ui-core/src/README.md`：

- 颜色 `X` → `--X` → `bg-X` / `text-X` / `border-X`
- 圆角 `radius-*` → `rounded-*`；间距 `spacing-*` → `p-*` / `gap-*`
- 字号 `display`、`title-1..3`、`body`、`body-sm`、`caption`、`label`、`timecode` → `text-*`
- 投影 `shadow-glass`、`shadow-glass-float`、`shadow-primary-glow` → `shadow-*`
- 磨砂 `blur-glass`、`blur-glass-sm` → `backdrop-blur-*`；`glass-saturate` 由 `glass*` 工具类使用

## 修改 token

1. 先在 Claude 设计系统里改，再同步到仓库，保持两边一致。
2. 颜色改 `libs/ui-core/src/styles/themes/theme.ts`，运行 `npx tsx libs/ui-core/src/styles/themes/build.ts` 重新生成 `variables.css`。
3. 圆角、间距、字体、字号改 `libs/ui-core/src/styles/globals.css`；投影和磨砂改 `libs/ui-core/src/styles/themes/glass.css`。
