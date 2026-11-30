# 分支维护

本文说明仓库的分支模型、合并方式、CI 与部署在各环节的行为、GitHub 仓库配置、
`.github` 目录中每个文件的作用，以及本地日常的更新、推送与发布命令。

## 1. 分支模型

| 分支     | 用途                                      | 如何更新                    | 更新后                                  |
| -------- | ----------------------------------------- | --------------------------- | --------------------------------------- |
| `dev`    | 默认分支，日常功能与修复的集成            | PR：工作分支、Dependabot    | 受影响套件通过后，立即部署 staging      |
| `main`   | 生产分支                                  | 只接受来自 `dev` 的发布 PR  | 全量测试再跑一次，通过后部署 production |
| 工作分支 | 一次改动，例如 `feat/login`、`fix/upload` | 不接收 PR，只作为 PR 的来源 | 合并后删除                              |

规则：

1. `dev`、`main` 都受保护：不能强推、不能删除，不能直接推送，只能通过 PR 修改。
2. 工作分支 → `dev` 的 PR 只运行受影响的套件，可用标签跳过部分设备测试（见第 4 节）。
3. PR 合入 `dev` 后，dev 推送再按“与上一次 dev 提交相比”的变更范围运行受影响的套件，通过后立即部署 staging。
   dev 不运行全量矩阵，合并越频繁，单次 CI 越小。
4. 发布时开 `dev → main` 的 PR。该 PR 运行**全量矩阵**（忽略所有跳过标签），通过后才能合并。
5. PR 合入 `main` 后，main 推送在合并提交上**再次运行全量矩阵**，通过后构建并部署 production。
6. `PR policy` 只允许两种 PR：任意工作分支 → `dev`，以及本仓库的 `dev` → `main`。

## 2. 合并方式

| 方向             | 方式                      | 原因                                                                       |
| ---------------- | ------------------------- | -------------------------------------------------------------------------- |
| 工作分支 → `dev` | **Rebase and merge**      | 历史线性、每个提交可读；工作分支合并后即删除，原 SHA 无需保留              |
| `dev` → `main`   | **Create a merge commit** | 保留 dev 的原提交；rebase 会在 main 上生成副本，之后每次发布都会重复或冲突 |
| 任何方向         | 不使用 Squash             | 丢失提交历史                                                               |

由此带来的配置要求：

- main 上的合并提交不会回到 dev，所以 main 不开启“合并前必须与目标分支同步”（dev 永远落后于这些合并提交），
  也不开启“线性历史”。发布 PR 的全量 CI 运行在 GitHub 生成的合并结果上，main 推送后还会再验证一次。
- dev 的 ruleset 保留 Merge 与 Rebase 两种方式，日常选择 Rebase；Squash 在仓库设置中关闭。

## 3. CI 与部署在各环节的行为

| 事件                          | 测试                                | 部署                            |
| ----------------------------- | ----------------------------------- | ------------------------------- |
| 开 PR 到 `dev` / 向 PR 推送   | 受影响的套件；可用标签跳过设备 E2E  | 无                              |
| PR 合入 `dev`（dev 推送）     | 相对上一次 dev 提交的受影响套件     | 通过后构建镜像并部署 staging    |
| 开 `dev → main` PR / 推送更新 | 全量矩阵，不读取标签                | 无                              |
| PR 合入 `main`（main 推送）   | 全量矩阵                            | 通过后构建镜像并部署 production |
| 每周日定时                    | 全量矩阵（dev，可提前发现环境漂移） | 无                              |
| 手动运行 CI / Desktop checks  | 全量矩阵 / Desktop 三平台           | 无                              |

- 修改测试编排、CI/发布脚本、Docker、依赖补丁或 workflow 的提交，即使在 dev 上也会自动升级为全量矩阵。
- staging 与 production 各自用本次提交构建镜像，在隔离基础设施中运行镜像验证后推送 GHCR，再按 digest 部署。
  部署前都会再次确认分支仍指向该提交，过时的排队任务会被拒绝。
- `Deploy` 工作流没有独立触发入口，只能由 CI 在 `Required checks` 通过后调用。部署失败时，在 Actions 中重跑
  该提交 CI 运行里失败的部署 job。

## 4. PR 标签

| 标签                | 作用（仅面向 dev 的 PR 生效）    |
| ------------------- | -------------------------------- |
| `ci:skip-mobile`    | 跳过 Mobile Android/iOS 设备 E2E |
| `ci:skip-desktop`   | 跳过 Desktop 三平台检查          |
| `ci:skip-extension` | 跳过 Chromium 扩展 E2E           |
| `ci:full`           | 运行全量矩阵，优先于所有跳过标签 |

- 只跳过设备/E2E 套件：所有受影响项目（包括 mobile、desktop）的 lint、类型检查、单测和构建仍会执行。
- 被跳过的部分最迟在 `dev → main` 的发布 PR 中执行；发布 PR 不读取任何标签。
- 加或去掉标签后，在该 PR 的 CI 运行页面选择 **Re-run all jobs**，或推送新提交，才会生效。

## 5. GitHub 仓库配置

### 5.1 合并按钮

Settings → General → Pull Requests：勾选 **Allow merge commits**（`dev → main` 使用）与 **Allow rebase merging**，
取消 **Allow squash merging**。可以开启 **Automatically delete head branches**：dev 是 `dev → main` PR 的来源，
但 dev 受 ruleset 保护，不会被自动删除。

### 5.2 Ruleset

`.github/rulesets/` 中的 JSON 是规则的唯一来源，`scripts/ci/rulesets.test.mjs` 检查它们与工作流的检查名称、
分支策略一致。

| 规则                                  | `dev`                          | `main`                         |
| ------------------------------------- | ------------------------------ | ------------------------------ |
| Bypass list                           | 空                             | 空                             |
| Restrict deletions                    | ✓                              | ✓                              |
| Block force pushes                    | ✓                              | ✓                              |
| Require linear history                | ✗                              | ✗                              |
| Require a pull request before merging | ✓                              | ✓                              |
| → Required approvals                  | 0                              | 0                              |
| → Require conversation resolution     | ✓                              | ✓                              |
| → Allowed merge methods               | Merge、Rebase                  | Merge                          |
| Require status checks to pass         | ✓                              | ✓                              |
| → Require branches to be up to date   | ✗                              | ✗                              |
| → Status checks                       | `Required checks`、`PR policy` | `Required checks`、`PR policy` |

- 两个分支的 `Required checks` 名称相同，但内容不同：面向 dev 时是受影响套件，面向 main 时是全量矩阵。
  分支由 PR 的目标决定，PR 作者无法通过标签降低 main 的门槛。
- Required approvals 为 0：单人维护时无法批准自己的 PR。团队增加成员后可改为 1 并开启 CODEOWNERS 审阅。
- `PR policy` 与 CI 运行的是 PR 自身版本的脚本和工作流，修改了这些文件的 PR 可以改变检查结果，
  因此涉及 `.github/`、`scripts/ci/`、`scripts/release/` 的 PR 需要特别审阅。main 推送后的全量 CI 使用
  已合并的版本。

修改规则时，先改 JSON 并通过 `pnpm ci:checks`，再更新 GitHub 上对应的 ruleset（`<id>` 用下面第一条命令查询）：

```sh
gh api repos/forkpath/postfly.io/rulesets --jq '.[] | {id, name}'
```

```sh
gh api -X PUT repos/forkpath/postfly.io/rulesets/<id> --input .github/rulesets/dev.json
```

新增 ruleset 用 `gh api -X POST repos/forkpath/postfly.io/rulesets --input .github/rulesets/main.json`。

### 5.3 核对线上与仓库一致

以下命令只读取设置，比较每个 ruleset 的规则部分：

```sh
for name in dev main; do
  id=$(gh api repos/forkpath/postfly.io/rulesets --jq ".[] | select(.name == \"$name\") | .id")
  diff <(jq -S '.rules' .github/rulesets/$name.json) \
    <(gh api repos/forkpath/postfly.io/rulesets/$id | jq -S '[.rules[] | del(.parameters.required_reviewers, .parameters.require_extra_approval_for_unattributed_changes)]') \
    && echo "$name: ok"
done
```

GitHub 读回时会补上 `required_reviewers`、`require_extra_approval_for_unattributed_changes` 等默认字段，比较时去掉它们。
线上不应存在 `dev`、`main` 以外的分支 ruleset，也不应有旧版分支保护
（`gh api repos/forkpath/postfly.io/branches/main/protection` 返回 404）。

### 5.4 规则配置错误时

ruleset 对管理员同样生效，但管理员始终可以在 Settings → Rules → Rulesets 中编辑规则，
或把 Enforcement status 临时改为 Disabled。修复后立即恢复为 Active，并按 5.3 核对。

## 6. `.github` 目录

| 文件                              | 作用                                                                                                              | 约束                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `workflows/ci.yml`                | 主 CI：按目标分支与影响范围选择套件，汇总为 `Required checks`；dev 推送后部署 staging，main 推送后部署 production | `Required checks` 是必需检查名称，不能改名                                  |
| `workflows/pr-policy.yml`         | `PR policy` 检查：工作分支只能面向 dev，main 只接受本仓库 dev 的发布 PR                                           | 不设分支过滤，任何 PR 都运行；检查名称不能改名                              |
| `workflows/deploy.yml`            | 部署：构建并验证本次提交的镜像，推送 GHCR 后部署到 staging 或 production                                          | 只能由 CI 调用：staging 来自 dev 推送，production 来自 main 推送            |
| `workflows/security.yml`          | 官方源依赖安全扫描与补丁上游检查；被 CI 调用，并每周定时运行                                                      | 不安装依赖即可运行                                                          |
| `workflows/desktop.yml`           | Desktop 各平台检查；被 CI 调用，可手动运行                                                                        | runner 可切换到自有机器，见 [自托管 Runner](self-hosted-runners.md)         |
| `workflows/release-desktop.yml`   | 根据已有的 `desktop-v*` 标签构建签名发布包（手动）                                                                | 始终使用托管 runner                                                         |
| `workflows/release-extension.yml` | 推送 `v*` 标签时先运行全量 CI，再打包发布浏览器扩展                                                               | 调用 CI 时必须授予 CI 及其各 job 申请的全部权限（有测试检查）；不会触发部署 |
| `rulesets/*.json`                 | dev、main 的分支规则（可导入 GitHub 的 JSON）                                                                     | 修改后先跑 `pnpm ci:checks` 再按第 5.2 节更新 GitHub                        |
| `dependabot.yml`                  | 每周创建 npm 与 GitHub Actions 依赖升级 PR                                                                        | `target-branch: dev`；机器人的运行不使用自有机器                            |
| `security-mitigations.json`       | 本地安全补丁的豁免记录（到期日、文件哈希）                                                                        | 到期后审计失败；记录的文件哈希变化会使豁免失效                              |
| `PULL_REQUEST_TEMPLATE.md`        | PR 描述模板：目标分支、合并方式、跳过标签、验证与兼容性                                                           | —                                                                           |
| `CODEOWNERS`                      | 所有文件的默认负责人 `@forkpath`                                                                                  | 团队扩大后可配合“需要 Code Owner 审阅”使用                                  |

工作流引用的脚本在 `scripts/ci/` 与 `scripts/release/`，说明见 [CI 脚本](../../scripts/ci/README.md)。

## 7. 本地命令与流程

本地的 `dev`、`main` 只用来**同步远端**，不要在上面直接提交。所有改动都在工作分支上完成。

### 7.1 同步本地受保护分支

```sh
git fetch origin --prune
```

```sh
git switch dev && git pull --ff-only
```

`--ff-only` 保证本地只会快进到远端版本；提示无法快进说明本地 dev 上有不该有的提交，见第 7.6 节。main 同理。

### 7.2 日常改动：工作分支 → dev

1. 从最新的远端 dev 创建工作分支：

   ```sh
   git fetch origin && git switch -c feat/login origin/dev
   ```

2. 开发并提交（提交信息遵循 commitlint 规范，例如 `feat(web): add login form`）。
3. 推送并开 PR：

   ```sh
   git push -u origin feat/login
   ```

   ```sh
   gh pr create --base dev --fill
   ```

4. 与移动端、桌面端无关的改动可加跳过标签，然后在 PR 的 CI 运行页面选择 Re-run all jobs：

   ```sh
   gh pr edit --add-label ci:skip-mobile --add-label ci:skip-desktop
   ```

5. `Required checks` 与 `PR policy` 通过后，在 PR 页面选择 **Rebase and merge**。合入后 dev 运行受影响套件并部署 staging。
6. 同步本地并删除工作分支（第 7.1、7.5 节）。

### 7.3 发布：dev → main

1. 在 staging 上确认要发布的版本。
2. 开发布 PR：

   ```sh
   gh pr create --base main --head dev --title "release: $(date +%Y-%m-%d)" --body "Release dev to production."
   ```

3. 等待全量矩阵的 `Required checks` 与 `PR policy` 通过，在 PR 页面选择 **Create a merge commit**（不能选 rebase）。
   PR 打开期间 dev 的新合并会自动进入该 PR，并重新运行全量矩阵。
4. 合入后 main 再次运行全量矩阵，通过后 `Deploy production` 构建镜像并部署 production。

### 7.4 PR 落后或冲突

面向 dev 的 PR 有冲突时，在本地变基到最新 dev：

```sh
git fetch origin && git rebase origin/dev
```

```sh
git push --force-with-lease
```

`--force-with-lease` 只用于**自己的工作分支**。`dev → main` 的 PR 正常不会冲突：main 只包含来自 dev 的合并提交。
出现冲突说明 main 被单独修改过，先找出原因，不要在 PR 页面直接解决。

### 7.5 删除已合并的工作分支

```sh
git switch dev && git pull --ff-only
```

```sh
git branch -D feat/login
```

```sh
git push origin --delete feat/login
```

用 Rebase and merge 合并后，本地工作分支的提交与 dev 上的副本 SHA 不同，`git branch -d` 会提示未合并，
确认 PR 已合并后用 `-D` 删除。

### 7.6 常见错误与恢复

| 情况                                | 处理                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 推送 dev/main 被拒绝（GH006/GH013） | 正常现象：dev 与 main 只能通过 PR 修改                                                                                     |
| 在本地 dev 上误提交了改动           | `git switch -c fix/my-change` 把提交带到新分支，再 `git switch dev && git reset --hard origin/dev` 让本地 dev 回到远端版本 |
| `git pull --ff-only` 提示无法快进   | 先用 `git log origin/dev..dev` 查看本地多出的提交；需要保留就按上一行移到工作分支，然后 `git reset --hard origin/dev`      |
| 从工作分支对 main 开了 PR           | `PR policy` 会失败。把 base 改为 dev；发布按第 7.3 节从 dev 开 PR                                                          |
| `dev → main` 误用了 rebase          | main 上多了 dev 提交的副本，两条分支已分叉；不要强推。下次发布时留意重复改动造成的冲突                                     |
| `PR policy` 提示目标分支不允许      | 在 PR 页面 Edit 把 base 改为 dev，或关闭后重新创建                                                                         |
| staging/production 部署失败         | 修复环境配置后，在该提交的 CI 运行中重跑失败的部署 job                                                                     |
