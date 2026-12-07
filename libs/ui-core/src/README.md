# ui-core

本模块提供共享 UI 工具、Tailwind CSS 集成，以及 Postfly 设计系统（液态玻璃 · 苔原绿）的全部 token。

视觉规范见 [`docs/design/design-system.md`](../../../docs/design/design-system.md)，token 与 Claude 设计系统「Postfly 设计系统 · 液态玻璃 + 苔原绿」一一对应。

## 目录内容

- `styles/globals.css`：Tailwind 入口；把颜色变量映射为 Tailwind token，并定义圆角、间距、字体、字号。
- `styles/themes/theme.ts`：唯一的配色源（OKLCH），包含亮色 `light` 与暗色 `dark` 两套。
- `styles/themes/build.ts`：由 `theme.ts` 生成 `variables.css`。
- `styles/themes/variables.css`：自动生成的颜色变量，不要手改。
- `styles/themes/glass.css`：玻璃效果 token（磨砂、饱和度、投影），亮暗各一套。
- `lib/utils.ts`：`cn()`，合并 Tailwind 类名。
- `types/index.ts`：`ThemeMode`、`ThemeConfig`、`ThemeColors` 等类型与断点。

## token 命名规则

设计系统里的 token 名就是 CSS 变量名，也是 Tailwind 工具类名的后半段：

| 设计系统 token                                                                   | CSS 变量           | Tailwind                                              |
| -------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------- |
| 颜色 `primary`、`glass-strong`、`wall-1` …                                       | `--primary` …      | `bg-primary`、`text-primary`、`border-glass-border` … |
| 圆角 `radius-sm/md/lg/xl/full`                                                   | `--radius-*`       | `rounded-sm/md/lg/xl/full`                            |
| 间距 `spacing-1 … spacing-16`                                                    | `--spacing-*`      | `p-4`、`gap-3` …                                      |
| 字体 `sans`、`mono`                                                              | `--font-*`         | `font-sans`、`font-mono`                              |
| 字号 `display`、`title-1/2/3`、`body`、`body-sm`、`caption`、`label`、`timecode` | `--text-*`         | `text-display` …                                      |
| 投影 `shadow-glass`、`shadow-glass-float`、`shadow-primary-glow`                 | `--shadow-*`       | `shadow-glass` …                                      |
| 磨砂 `blur-glass`、`blur-glass-sm`                                               | `--blur-*`         | `backdrop-blur-glass` …                               |
| 饱和度 `glass-saturate`                                                          | `--glass-saturate` | 由 ui-web 的 `glass*` 工具类使用                      |

## 明暗模式

只有一套配色，不再支持切换主题色。明暗由根元素的 class 决定：

```html
<html class="light"
  >…</html
>
<html class="dark"
  >…</html
>
```

Web / Desktop 由 next-themes 写入，插件在布局里写入，移动端由 Uniwind `setTheme` 切换。

## 修改 token

1. 先在 Claude 设计系统里改（保持两边一致）。
2. 颜色：改 `styles/themes/theme.ts`，运行 `npx tsx libs/ui-core/src/styles/themes/build.ts` 重新生成 `variables.css`；新增颜色还要在 `globals.css` 的 `@theme inline` 里加 `--color-<name>`。
3. 圆角、间距、字体、字号：改 `globals.css` 的 `@theme`。投影、磨砂：改 `glass.css`。

## 导出内容

- 类型与常量：`ThemeMode`、`ThemeConfig`、`ThemeColors`、`ColorVariable`
- 配色：`theme`（`theme.light` / `theme.dark`，供邮件模板等非 CSS 场景使用）
- 工具函数：`cn()`
- Hooks：`useMediaQuery`、`useBreakpoint`
