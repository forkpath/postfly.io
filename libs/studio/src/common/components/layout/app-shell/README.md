# AppShell

管理后台（`/admin`）的两级导航外壳：左侧一级菜单，旁边是当前模块的二级导航，右侧是页面内容。

产品页面（Home、Library、Studio、Radar、Publish）不使用它，而是使用 `modules/product/product-shell.tsx`。账号和工作区的设置也不在这里：它们是产品外壳里的「设置」弹窗（`modules/settings`，见 `docs/plan/decisions.md` 的 D-069）。本外壳左下角只有一个「返回 Postfly」的链接。

## 文件

```
app-shell/
├── index.tsx                  # 外壳本体
├── primary-navigation.tsx     # 一级菜单（展开、折叠、小屏三种形态）
├── app-header.tsx             # 顶栏
├── nav-config.ts              # 模块导航配置的类型和工具函数
├── secondary-nav-context.tsx  # 模块向外壳提供二级导航内容
├── secondary-nav-renderer.tsx # 按配置渲染二级导航
├── navigation-store.ts        # 记住每个模块最后访问的子页面（localStorage）
├── use-navigation-route.ts    # 路由变化时写入上面的记录
├── use-navigation-actions.ts  # 点击菜单时跳到该模块最后访问的子页面
└── use-hover-navigation.ts    # 折叠状态下悬停展开子菜单
```

## 用法

```tsx
const menu: AppShellMenuItem[] = [
  {
    label: 'admin',
    href: '/admin',
    icon: <Icons.Shield className="size-6" />,
    defaultSubRoute: getDefaultSubRoute(adminNavConfig), // 第一次点击时去的子页面
    subItems: flattenNavConfig(adminNavConfig)
  }
]

<AppShell user={currentUser} menu={menu}>
  <Outlet />
</AppShell>
```

模块在自己的布局里用 `SecondaryNavProvider` 提供二级导航，配置来自模块的 `nav-config`（单一数据源）。

## 行为

- 点击一级菜单：跳到该模块上次访问的子页面，没有记录时跳到 `defaultSubRoute`。
- 路径匹配按路径边界进行：`/admin` 匹配 `/admin/users`，不匹配 `/administrator`。
- 记录保存在 localStorage 的 `navigation-storage`，刷新后仍然有效。
