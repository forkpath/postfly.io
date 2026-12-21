连**测试环境**（`https://yambalucy.com`）的桌面端安装包与浏览器插件包，只用于走查，不是正式版本。构建自提交 `{{commit}}`。

安装包没有签名，系统会拦一次，按下面的方式放行。走查条目见 `docs/plan/acceptance/M1-walkthrough.md`。

## 桌面端

| 系统                | 文件                              |
| ------------------- | --------------------------------- |
| macOS（Apple 芯片） | `Postfly-staging-*-mac-arm64.dmg` |
| macOS（Intel）      | `Postfly-staging-*-mac-x64.dmg`   |
| Windows（64 位）    | `Postfly-staging-*-win-x64.exe`   |

- **macOS**：打开 dmg，把 Postfly 拖进「应用程序」。第一次打开会提示「已损坏」或「无法验证开发者」，在终端执行一次 `xattr -cr /Applications/Postfly.app` 后再打开。
- **Windows**：运行 exe，SmartScreen 提示时点「更多信息」→「仍要运行」。
- 测试包不会自动更新，要换新版本请重新下载安装。它和正式版是同一个应用，同一台电脑上只装其中一个。

## 浏览器插件

先把对应的 zip 解压到一个固定的文件夹（之后不要移动或删除）。

- **Chrome**（`…-chrome.zip`）：打开 `chrome://extensions`，打开右上角「开发者模式」，点「加载已解压的扩展程序」，选解压出的文件夹。
- **Edge**（`…-edge.zip`）：打开 `edge://extensions`，打开「开发人员模式」，点「加载解压缩的扩展」。
- **Firefox**（`…-firefox.zip`，140 以上）：打开 `about:debugging#/runtime/this-firefox`，点「临时载入附加组件」，选解压文件夹里的 `manifest.json`。Firefox 重启后需要重新载入。

## 手机

手机端的测试包不在这里：iOS 走 TestFlight，Android 走 Google Play 内部测试，步骤见 `apps/mobile/GUIDE.md` 6.3。

`SHA256SUMS` 是各文件的校验值。
