# 营销页面

`_marketing` 是 TanStack Router 的无路径布局，提供导航栏、页面 Outlet 与页脚，不增加 URL 前缀。

| 文件                  | URL                | 内容                                                    |
| --------------------- | ------------------ | ------------------------------------------------------- |
| `index.tsx`           | `/`                | Landing Page：3D Hero、目标人群、三条主线、多端协作等   |
| `pricing.tsx`         | `/pricing`         | Free / Plus / Pro 套餐、逐项对比、积分说明              |
| `download.tsx`        | `/download`        | Web、桌面、移动端、浏览器插件的核心功能与下载入口       |
| `support/faq.tsx`     | `/support/faq`     | 常见问题（分类 + 搜索）                                 |
| `support/contact.tsx` | `/support/contact` | 联系我们                                                |
| `support/index.tsx`   | `/support`         | 跳转到 `/support/faq`                                   |
| `contact.tsx`         | `/contact`         | 旧地址，跳转到 `/support/contact`（产品内仍引用此地址） |

## 代码位置

- 组件：`apps/web/src/components/marketing`，按 `layout`、`hero`、`landing`、`pricing`、`download`、`support`、`ui` 分目录。
- 数据：`apps/web/src/constants/marketing`。套餐数字来自 PRD 第 11 节；下载地址在 `clients.ts`，`href` 为 `null` 时页面显示「Coming soon」，安装包发布后把地址填进去即可。
- 文案：`libs/i18n/src/translations/{en,zh}/marketing.json` 的 `site` 键。**英文是主要语言**，中文为辅；改文案时两种语言一起改，`pnpm ci:checks` 会检查两边的键一致。
- 页面标题与描述：`apps/web/src/utils/seo.ts` 的 `MARKETING_META`（英文）。

## Hero 的 3D 场景

`components/marketing/hero` 用 three.js 画出「收如细流，发如飞瀑」：素材卡片沿细流汇入玻璃 Logo 的隧道，再化作成品帖子倾泻而出；指针移动带来视差，按住画面「开闸」加速。

- three.js 通过 `lazy()` 只在浏览器按需加载，不影响首屏与 SSR。
- 轨迹是 `flow-math.ts` 里的纯函数，有单测；卡片贴图由 `card-textures.ts` 用 Canvas 2D 现画，随明暗主题换色。
- 浏览器没有 WebGL 时显示 `hero-fallback.tsx` 的静态插画；系统开启「减少动态效果」时场景只画一帧。

## 目前是示意内容、上线前要替换的部分

- 用户评价（`site.testimonials`）是示例文案。
- 桌面端、移动端、浏览器插件的下载地址还没有（`clients.ts`）。
- 联系表单没有接后端接口：提交时用访客自己的邮件应用打开一封填好的邮件，收件地址是 `constants/marketing/site.ts` 的 `CONTACT_EMAIL`。
- 定价页「一个积分能做什么」里的消耗量是估算，等 M2 接入积分计量后按实际数字更新。

开发与构建入口见 [Web README](../../../README.md)。

## 服务端渲染与语言

- 根路由把打包好的英文语言包（`@libs/i18n/bundled`）交给 `I18nProvider`，所以服务端返回的 HTML 里已经有正文，搜索引擎不必执行脚本。
- 服务端与浏览器首帧固定输出英文；访客切换过语言时，选择记在 `locale` cookie 里，页面接管完成后再切换过去。
- 端到端测试 `marketing application` 会直接检查服务端 HTML 是否含正文。
