# 开发计划与验收

第一版按里程碑分阶段交付，依据如下：

- [Postfly 第一版开发计划](https://claude.ai/artifact/Jrs4gzkuHGNQmvX8P6jsnY)：阶段划分、范围、估算与风险。
- [Postfly 第一版产品需求文档](https://claude.ai/artifact/VLb8WdpjT5mEKFb7gDwaNJ)：需求编号 C、P、D、W 与套餐。
- [Postfly 第一版技术方案设计](https://claude.ai/artifact/WMjNHUHFwb65GZf4KErmdU)：新增库、数据模型、部署。

状态「待走查」表示开发与自动化验收已完成，等 M1 结束时的集中走查（staging 与真机）。
M1 的开发已在 2026-12-20 全部完成，集中走查按 [M1 走查清单](acceptance/M1-walkthrough.md) 执行：
它把各阶段的待走查条目按「先准备什么、在哪个端上做」重新排了一遍，并列出复盘时建议重点看的决策。

每个子阶段在 [acceptance](acceptance/) 下有一份验收清单，文件名为阶段编号。清单里的每一条标明是自动化还是手工，
自动化条目链接到对应的测试文件，手工条目记录走查结果。子阶段只有在「CI 全绿、自动化验收通过、staging 与真机走查通过」
三项都满足后才算完成。

| 阶段            | 验收清单                      | 状态   |
| --------------- | ----------------------------- | ------ |
| M0 地基         | [M0.md](acceptance/M0.md)     | 待走查 |
| M1.1 资产库     | [M1.1.md](acceptance/M1.1.md) | 待走查 |
| M1.2 文档协作   | [M1.2.md](acceptance/M1.2.md) | 待走查 |
| M1.3 浏览器插件 | [M1.3.md](acceptance/M1.3.md) | 待走查 |
| M1.4 移动端收集 | [M1.4.md](acceptance/M1.4.md) | 待走查 |
| M2 起           | 进入该阶段时创建              | 未开始 |

需要决策的地方及其背景记录在 [decisions.md](decisions.md)。

自动化用例按阶段打标签，标题里带 `@m0` 这样的阶段标记，便于单独运行某一阶段或在上架前全量回归。
