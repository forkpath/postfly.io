# Postfly 设计系统：线条极简 · 苔原绿

> 2026-12-05 确认了「液态玻璃 · 苔原绿」。2027-01-02 用户在实际使用后确认改为「线条极简」（决策 D-073）：主题配色不变，界面靠细线和留白分区，玻璃只留给浮层。Figma 文件里的规则说明在 Foundations 页「Lines style · rules (2027-01-02)」。

## 设计原则

- **内容是主角，界面退后。** 应用内页面是平的底色（`bg-background`），没有墙纸、没有投影。数字资产本身占据视觉重心。
- **用线分区，不用卡片分区。** 侧栏、顶栏、工具栏、信息面板贴边，相互之间只有 1px 的 `border` 细线；列表是一张表，行与行之间是细线，不是一张张卡片。
- **玻璃只表示「浮在上面」。** 命令面板、对话框、菜单、Sheet、提示、批量操作条、上传托盘用磨砂玻璃和大圆角；叠在图片和视频上的控件用深色玻璃。其他地方不用玻璃。
- **控件克制。** 控件圆角 8px；胶囊形只用于徽标、开关、头像和计数。一个视图里只有一个实心主按钮，其余是文字按钮或图标按钮。筛选和分类用带下划线的文字标签。
- **文字不换行。** 列表里的标题、说明和日期单行显示，超长用省略号。层次靠字号和颜色（`foreground` / `muted-foreground`），不靠底色块。
- **动效代替装饰。** 状态变化用 120–320ms 的过渡说明；系统设置了「减少动态效果」时不做过渡。
- **稳重、有秩序，但留有可能。** 品牌色是取自大地的苔原绿，避开高饱和的橙、青、红、蓝、紫。明暗两套共用同一套结构。
- **应用内不出现品牌。** 见 D-072。登录页、引导页、官网保留品牌和墙纸。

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

## 表面与材质

| 表面              | 用途                                                  | Web 工具类                 | RN                              |
| ----------------- | ----------------------------------------------------- | -------------------------- | ------------------------------- |
| 页面              | 应用内所有页面、侧栏、顶栏、工具栏                    | `bg-background`            | `bg-background`                 |
| 细线              | 区域之间、表格行之间、分组卡片的边框                  | `border-border border(-x)` | `border-border`                 |
| 选中 / 悬停       | 当前导航项、选中的行；悬停                            | `bg-muted` / `bg-accent`   | `bg-muted`                      |
| 浮层 glass-strong | 命令面板、对话框、菜单、下拉、Sheet、批量条、上传托盘 | `glass-strong`             | `<GlassView material="strong">` |
| 媒体上的玻璃      | 叠在图片/视频上的标签、播放条、查看器里的控件         | `glass-on-media`           | `<GlassView>` + 深色底          |
| 墙纸              | 只用于登录页、引导页、官网                            | `wallpaper`                | 引导页背景                      |

- 材质 token 定义在 `libs/ui-core/src/styles/themes/glass.css`。`glass` 和 `glass-thin` 两个工具类保留给官网，应用内不再使用。
- 磨砂：`blur-glass` 30px、`glass-saturate` 180%。投影只有浮层用（`shadow-glass-float`）。
- React Native 没有 `backdrop-filter`，用 `expo-blur` 的 `BlurView` 做磨砂，`GlassView` 已封装（`@libs/ui-native`）。

## 圆角与尺寸

圆角直接定义为 `--radius-*`，Tailwind 圆角映射：

| 类名           | 值   | 用途                                 |
| -------------- | ---- | ------------------------------------ |
| `rounded-xl`   | 16px | 对话框、命令面板、批量条             |
| `rounded-lg`   | 12px | 菜单、分组卡片、网格里的缩略图       |
| `rounded-md`   | 8px  | 按钮、输入框、导航项、列表里的缩略图 |
| `rounded-sm`   | 6px  | 小块、复选框                         |
| `rounded-full` | 胶囊 | 徽标、开关、头像、计数               |

固定高度：顶栏 52px，工具栏 44px，列表行 56px，控件 32px（紧凑）/ 36px（默认）。侧栏展开 232px，收起 64px。

## 字体

- 无衬线：Inter + 思源黑体（Noto Sans SC），回退到 PingFang SC / Microsoft YaHei / 系统字体。
  - Web / Desktop / 插件：`@fontsource-variable/inter` 自托管，中文走系统字体。
  - 移动端：`@expo-google-fonts/inter`，中文走系统字体。
- 等宽：Geist Mono（时间码、数值），Web 端用 `@fontsource-variable/geist-mono` 自托管。
- 标题字距 `tracking-tight`（约 -2.5%），正文 14–15px，行高 1.6–1.75。

## 组件约定

- **Button**：圆角 8px，`font-medium`。`default` 是主题色实心、无投影，一个视图只放一个；`outline` 是细线边框透明底；`ghost` 用于工具栏。尺寸 `sm` 32px、`default` 36px、`lg` 44px。
- **Input / Select trigger**：圆角 8px，细线边框，透明底，高 36px。
- **Card**：细线边框、圆角 12px、无底色无投影，只用于把一组内容框在一起；列表不要用卡片。
- **Popover / DropdownMenu / Select content / Dialog / Sheet**：`glass-strong`。
- **Tabs**：文字标签，选中项加 2px 下划线；默认样式带一条底部细线。
- **列表**：表头（11px 大写、`muted-foreground`）加细线分隔的行，行高 56px，单元格单行省略。
- **Switch**：主题色轨道 + 白色圆钮。
- **Badge**：新增 `glass`、`media` 变体；`success` 改为浅底深字。

## 与 Claude 设计系统一一对应

设计系统「Postfly 设计系统 · 线条极简 + 苔原绿」（Claude Design System）中的 token 名就是仓库里的 CSS 变量名和 Tailwind 工具类名，规则见 `libs/ui-core/src/README.md`：

- 颜色 `X` → `--X` → `bg-X` / `text-X` / `border-X`
- 圆角 `radius-*` → `rounded-*`；间距 `spacing-*` → `p-*` / `gap-*`
- 字号 `display`、`title-1..3`、`body`、`body-sm`、`caption`、`label`、`timecode` → `text-*`
- 投影 `shadow-glass`、`shadow-glass-float`、`shadow-primary-glow` → `shadow-*`
- 磨砂 `blur-glass`、`blur-glass-sm` → `backdrop-blur-*`；`glass-saturate` 由 `glass*` 工具类使用

## 修改 token

1. 先在 Claude 设计系统里改，再同步到仓库，保持两边一致。
2. 颜色改 `libs/ui-core/src/styles/themes/theme.ts`，运行 `npx tsx libs/ui-core/src/styles/themes/build.ts` 重新生成 `variables.css`。
3. 圆角、间距、字体、字号改 `libs/ui-core/src/styles/globals.css`；投影和磨砂改 `libs/ui-core/src/styles/themes/glass.css`。
