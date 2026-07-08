# Rondo Loop 核心产品设计与开发顺序

> 文档状态：v0.2 — 编程智能体扩展
> 日期：2026-07-07
> 产品形态：Local-first 桌面编程 Agent
> 首发平台：macOS
> 模型接入：火山引擎方舟单一 Provider

## 1. 文档目的

本文档只定义 Rondo Loop 当前版本最重要的产品设计。

Rondo Loop 首版不是完整 IDE，也不追求成为功能最丰富的 Agent。它首先是一个能够正常聊天、保存会话、接入模型的桌面 Agent；在这个基础上，只把以下三个问题做深：

1. 记忆不可见。
2. 上下文不可见。
3. 压缩过程不可审计。

本文档中的功能、页面、数据和开发顺序都必须直接服务于这三个问题。与这三个问题无直接关系的内容不进入当前版本。

本文档描述产品“是什么”和“如何使用”，暂不展开代码目录、接口协议、数据库表结构和算法实现。

## 2. 产品定义

### 2.1 产品名称

**Rondo Loop**

Rondo 是一种主题经过变化后反复回归的音乐形式。它对应 Agent 的工作过程：接收信息、形成上下文、作出回答、留下记忆、压缩历史，然后带着保留下来的内容继续下一轮。

### 2.2 一句话定位

Rondo Loop 是一个让记忆、上下文和压缩过程都清晰可见的桌面聊天 Agent。

### 2.3 核心表达

> Every memory has a source.  
> Every response has a context receipt.  
> Every compression leaves a record.

中文表达：

> 每一条记忆都有来源。  
> 每一次回答都有上下文回执。  
> 每一次压缩都有完整记录。

### 2.4 当前产品范围

当前版本只包含：

- macOS 桌面应用。
- 单一模型 Provider。
- 基础聊天与流式输出。
- 会话创建、保存和恢复。
- 记忆候选、记忆审核和长期记忆。
- 上下文清单与上下文回执。
- 上下文压缩、压缩记录和恢复。
- 本地数据管理。
- 最基本的模型与应用设置。

## 3. 三个核心问题

### 3.1 记忆不可见

#### 问题表现

普通 Agent 可能在后台自动提取和保存记忆，但用户通常不知道：

- Agent 记住了什么。
- 这条记忆来自哪句话。
- 记忆是否准确。
- 记忆会在哪些会话中生效。
- 某条记忆是否已经过期。
- Agent 本轮是否使用了这条记忆。

#### Rondo Loop 的解决方式

Agent 不能把模型自动提取的内容直接当作长期事实。它只能先提出一条 **Memory Candidate**。

候选记忆进入 **Memory Inbox**，用户可以：

- 接受。
- 修改后接受。
- 拒绝。
- 暂不处理。
- 查看原始消息来源。

只有被接受的内容才成为 Active Memory，并允许在后续会话中自动召回。

#### 设计目标

用户随时能够回答：

> Rondo Loop 记住了什么，为什么记住，它来自哪里，现在是否仍然有效？

### 3.2 上下文不可见

#### 问题表现

聊天界面只能展示用户与模型的消息，但每次模型调用往往还包含系统提示、历史消息、摘要、记忆和其他隐藏内容。

用户通常不知道：

- 本轮实际发送给模型的内容有哪些。
- 为什么选中了这些内容。
- 哪些历史内容没有被发送。
- 某条记忆是否进入了本轮请求。
- 每类内容消耗了多少上下文空间。
- 切换模型后上下文是否发生变化。

#### Rondo Loop 的解决方式

每次模型调用之前生成一份 **Context Manifest**，调用完成后生成一份 **Context Receipt**。

Context Manifest 表示“准备发送什么”；Context Receipt 表示“最终实际发送了什么”。

用户可以展开查看：

- 本轮包含的上下文。
- 被排除的上下文。
- 被摘要或截断的上下文。
- 每项内容的来源、选择原因和 Token 估算。

#### 设计目标

用户随时能够回答：

> 模型为什么会这样回答，它这一轮究竟看到了什么？

### 3.3 压缩过程不可审计

#### 问题表现

当会话越来越长，系统必须摘要或删除一部分历史内容。普通 Agent 的压缩通常发生在后台，用户不知道：

- 压缩何时发生。
- 哪些内容被保留。
- 哪些内容被删除。
- 哪些内容被改写成摘要。
- 重要目标、约束和未完成事项是否丢失。
- 压缩后 Agent 为什么开始偏离原来的方向。

#### Rondo Loop 的解决方式

每次压缩都生成一份 **Compression Record**。

Compression Record 必须展示：

- 压缩发生的原因。
- 压缩前后的 Token 估算。
- 被保留的内容。
- 被摘要的内容。
- 被移除的内容。
- 压缩后重新注入的内容。
- 压缩后形成的恢复摘要。

用户可以查看压缩记录，并在继续会话前确认压缩后的核心状态。

#### 设计目标

用户随时能够回答：

> 这次压缩改变了什么，Agent 是否仍然掌握继续任务所需的信息？

## 4. Rondo 工作方式

Rondo Loop 的工作方式由六个连续阶段组成。

### 4.1 Receive

用户发送一条消息。系统保存原始内容，并将它作为当前轮次的主要输入。

### 4.2 Assemble

系统收集本轮可能需要的历史消息、有效记忆、系统规则和已有摘要，形成 Context Manifest。

### 4.3 Respond

系统把最终上下文发送给模型，流式展示回答，并记录实际请求对应的 Context Receipt。

### 4.4 Observe

回答完成后，系统判断本轮对话中是否出现值得长期保存的信息。符合条件的内容只生成 Memory Candidate，不直接写入长期记忆。

### 4.5 Review

用户处理 Memory Inbox，同时可以查看本轮 Context Receipt。

### 4.6 Compact

当上下文接近模型限制，或者用户主动触发压缩时，系统生成恢复摘要和 Compression Record，然后使用压缩后的上下文继续会话。

整个过程形成稳定循环：

```text
Receive
  → Assemble
  → Respond
  → Observe
  → Review
  → Compact when needed
  → Receive again
```

## 5. 核心概念

### 5.1 Session

一段可以保存和恢复的连续对话。Session 包含消息、记忆候选、上下文回执和压缩记录。

### 5.2 Turn

一次用户消息和对应模型回答构成一个 Turn。每个 Turn 都关联自己的 Context Manifest 与 Context Receipt。

### 5.3 Memory Candidate

系统从对话中识别出的候选记忆。它尚未获得长期有效性，必须等待用户处理。

### 5.4 Memory Item

被用户接受、允许在后续会话中召回的信息。每条 Memory Item 都有来源、作用域、类型、状态和时间信息。

### 5.5 Memory Inbox

集中处理候选记忆的界面。用户在这里决定哪些信息应该被长期保留。

### 5.6 Context Item

本轮模型调用中的一项独立信息，例如系统规则、某条历史消息、某条记忆或某份会话摘要。

### 5.7 Context Manifest

模型调用前生成的候选上下文清单，描述系统准备选择哪些 Context Item。

### 5.8 Context Receipt

模型调用完成后形成的最终上下文回执，必须与真实发送给模型的请求保持一致。

### 5.9 Compression Record

一次上下文压缩的完整记录，说明压缩原因、前后差异和恢复状态。

## 6. 页面设计

### 6.1 整体布局

应用由三个主要区域组成：

#### 左侧：Sessions

- 新建会话。
- 会话历史。
- 会话标题。
- 最后更新时间。
- 当前模型。
- 会话是否发生过压缩。
- 未处理记忆候选数量。

#### 中间：Chat

- 用户消息。
- Agent 回答。
- 流式输出状态。
- 输入框。
- 发送与停止。
- 当前模型。
- 本轮 Context Receipt 入口。
- 本轮产生的 Memory Candidate 提示。

#### 右侧：Inspector

Inspector 默认可以收起，包含三个 Tab：

- Context：上下文清单与回执。
- Memory：候选记忆与长期记忆。
- Compression：压缩历史与差异。

### 6.2 首次启动

首次启动只完成必要配置：

1. 填写火山引擎方舟 API Key。
2. 填写或选择模型 ID。
3. 测试连接。
4. 进入第一个空白 Session。

### 6.3 普通聊天

1. 用户输入消息。
2. 系统显示 Preparing Context 状态。
3. Context Manifest 形成。
4. 模型开始流式回答。
5. 回答结束后显示 Context Receipt 图标。
6. 如果产生候选记忆，显示 Memory Candidate 提示。

用户不必每次打开 Inspector。三个核心能力应该一直存在，但不打断正常聊天。

## 7. 记忆设计

### 7.1 记忆类型

当前版本只使用四类记忆：

| 类型 | 含义 | 示例 |
|---|---|---|
| Preference | 用户稳定偏好 | 回答优先使用中文 |
| Decision | 用户已经作出的决定 | 产品名称确定为 Rondo Loop |
| Fact | 后续可能持续有用的事实 | 当前项目采用 TypeScript |
| Constraint | Agent 应持续遵守的限制 | 未经允许不自动修改长期记忆 |

### 7.2 记忆作用域

当前版本只保留两种作用域：

- Global：在所有 Session 中可以召回。
- Session：只在当前 Session 中有效。

### 7.3 记忆状态

- Candidate：等待处理。
- Active：用户已接受，可以召回。
- Rejected：用户已拒绝。
- Archived：保留记录，但不再自动召回。

### 7.4 候选记忆设计

每条 Memory Candidate 展示：

- 候选内容。
- 建议类型。
- 建议作用域。
- 为什么值得记住。
- 原始用户消息。
- 原始 Session 和时间。
- 是否与现有记忆重复或冲突。

用户操作：

- Accept：原样接受。
- Edit and Accept：修改后接受。
- Reject：拒绝保存。
- Later：保留在 Inbox，稍后处理。

### 7.5 长期记忆设计

Active Memory 列表按照类型组织。每条记忆显示：

- 内容。
- 类型。
- 作用域。
- 来源。
- 创建时间。
- 最近一次召回时间。
- 召回次数。
- 编辑和归档操作。

用户修改记忆后，旧内容保留在变更历史中，避免无法判断一条记忆为什么发生变化。

### 7.6 记忆召回设计

系统准备上下文时，可以从 Active Memory 中选择相关内容。

被召回的记忆必须出现在 Context Manifest 和 Context Receipt 中，并显示：

- 本轮是否实际使用。
- 与当前消息的关联原因。
- 占用的 Token 估算。
- 来源入口。

如果没有记忆进入本轮上下文，Context Receipt 应明确显示“本轮未使用长期记忆”，而不是保持沉默。

### 7.7 记忆存储表现

用户可见的长期记忆使用 Markdown 表达，以便直接阅读、导出和手工编辑。

系统状态与来源关系不混入正文展示。即使底层保存了额外元数据，用户看到的记忆仍然应当是清晰、简洁的自然语言内容。

## 8. 上下文设计

### 8.1 上下文来源

当前版本只允许以下内容成为 Context Item：

- 固定系统规则。
- 用户当前消息。
- 最近对话消息。
- Active Memory。
- 最近一次恢复摘要。
- 当前 Session 的必要状态。

### 8.2 上下文优先级

| 优先级 | 内容 | 规则 |
|---|---|---|
| P0 | 系统安全规则、用户当前消息 | 不得删除 |
| P1 | 用户明确约束、Active Memory、恢复摘要 | 压缩后优先恢复 |
| P2 | 最近对话消息 | 根据上下文空间选择 |
| P3 | 较旧历史、重复内容 | 优先摘要或移除 |

### 8.3 Context Manifest 设计

Context Manifest 在请求发送前形成。每个 Context Item 展示：

- 内容类型。
- 内容摘要。
- 来源。
- 选择原因。
- 优先级。
- Token 估算。
- Included、Excluded 或 To Compact 状态。

正常聊天不会要求用户确认 Manifest。它主要用于透明展示和问题排查。

### 8.4 Context Receipt 设计

Context Receipt 必须从最终模型请求生成，不能由另一套前端逻辑推测。

它包含：

- 模型名称。
- 请求时间。
- 总上下文 Token 估算。
- 各类上下文所占比例。
- 最终 Included 内容。
- 最终 Excluded 内容。
- 被摘要或截断的内容。
- 本轮召回的记忆。
- 是否使用恢复摘要。

### 8.5 Context Receipt 的默认显示

聊天消息旁只显示一个简洁入口，例如：

```text
Context · 18 items · 12.4K estimated tokens
```

展开 Inspector 后再显示详细内容。默认视图先展示分类统计：

- System。
- Current message。
- Conversation history。
- Memory。
- Recovery summary。

用户继续展开某一分类后，才看到具体 Context Item。

### 8.6 上下文预算表现

界面展示：

- 当前模型上下文窗口。
- 本轮预计使用量。
- 剩余空间。
- 距离自动压缩阈值的距离。

不要求用户理解复杂 Token 计算，只需要明确显示 Normal、Approaching Limit 和 Compression Required 三种状态。

## 9. 压缩设计

### 9.1 压缩触发

当前版本支持两种触发方式：

- Automatic：上下文接近限制时自动触发。
- Manual：用户主动选择 Compact Session。

### 9.2 压缩目标

压缩不是简单删除旧消息，而是把长历史转换成可恢复的结构化状态，同时保留最近对话。

恢复摘要至少包含：

- 当前对话主题。
- 用户已经确认的决定。
- 用户偏好与限制。
- 已经解决的问题。
- 尚未解决的问题。
- 当前正在讨论的内容。
- 继续对话需要知道的事实。
- 被引用的 Active Memory。

### 9.3 Compression Record

每次压缩展示：

- 触发方式和时间。
- 使用的模型。
- 压缩前 Token 估算。
- 压缩后 Token 估算。
- 历史消息总数。
- 保留的最近消息。
- 转入恢复摘要的内容。
- 被完全移除的内容。
- 压缩后重新注入的 Active Memory。

### 9.4 压缩差异视图

Compression Inspector 使用三个分区：

- Kept：保留原文的内容。
- Summarized：进入恢复摘要的内容。
- Removed：不再进入后续上下文的内容。

用户可以从 Summarized 内容跳回原始消息，检查摘要是否正确。

### 9.5 压缩确认

自动压缩完成后，正常聊天可以继续，但界面必须显示清晰通知。

用户可以：

- 查看压缩记录。
- 编辑恢复摘要。
- 恢复被错误删除的信息到摘要。
- 将重要信息转为 Memory Candidate。

### 9.6 压缩后的恢复

后续请求至少包含：

- 固定系统规则。
- 恢复摘要。
- Active Memory 中与当前消息相关的内容。
- 压缩后保留的最近消息。
- 用户当前消息。

每次使用恢复摘要时，Context Receipt 必须明确标注。

## 10. 模型与设置设计

### 10.1 Provider 范围

当前版本只接入火山引擎方舟，不设计多 Provider 切换。

### 10.2 必要设置

- API Key。
- Base URL。
- 模型 ID。
- Context Window。
- 最大输出 Token。
- 连接测试。

设置页面不展示 Provider 市场、模型推荐和复杂路由规则。

### 10.3 模型异常

界面需要区分：

- 配置错误。
- 鉴权失败。
- 网络错误。
- 请求超时。
- 上下文过长。
- Provider 返回未知错误。

错误发生时保留用户消息和当前 Context Manifest，允许用户重试。

## 11. 本地数据设计

### 11.1 本地保存内容

- Session。
- Turn 与消息。
- Memory Candidate。
- Active Memory。
- Context Manifest。
- Context Receipt。
- Compression Record。
- 恢复摘要。
- 模型设置。

### 11.2 数据可见性

用户可以在应用中查看：

- 所有长期记忆。
- 所有未处理候选记忆。
- 每轮上下文回执。
- 每次压缩记录。
- 当前 Session 的恢复摘要。

### 11.3 数据控制

用户可以：

- 删除一个 Session。
- 删除或归档一条 Memory。
- 清空 Memory Inbox。
- 导出长期记忆 Markdown。
- 导出单个 Session。
- 删除全部本地数据。

## 12. 技术栈

本节只确定当前产品所需的最小技术选型，不展开实现细节。

| 层级 | 技术选型 | 用途 |
|---|---|---|
| 桌面容器 | Electron | macOS 桌面应用与本地能力 |
| UI | React + TypeScript | 聊天、Inspector 与设置界面 |
| 构建 | Vite | 桌面渲染端开发与构建 |
| 包管理 | pnpm | 项目依赖与脚本管理 |
| Runtime | Node.js 22 LTS | 本地数据、模型请求与流处理 |
| 样式 | Tailwind CSS + CSS Variables | 界面与主题 |
| 图标 | Lucide | 桌面操作图标 |
| UI 状态 | Zustand | 会话和 Inspector 交互状态 |
| 数据校验 | Zod | 配置与模型数据校验 |
| 本地数据库 | SQLite + Drizzle | Session、消息、来源和状态关系 |
| 记忆正文 | Markdown | 用户可读、可编辑、可导出 |
| 事件记录 | JSONL | 上下文和压缩过程记录 |
| Markdown 解析 | unified/remark | 结构化读取与展示 Markdown |
| 模型接入 | 火山引擎方舟 API | 单一模型 Provider |
| 日志 | pino | 本地结构化诊断日志 |
| 测试 | Vitest + Playwright | 核心逻辑与桌面流程验证 |
| 打包 | electron-builder | macOS 应用打包 |

## 13. 当前开发优先级

本项目不按“页面数量”推进，而按三个核心问题逐层建立能力。

| 顺序 | 开发内容 | 优先级 | 为什么先做 |
|---|---|---|---|
| 1 | 最小桌面聊天闭环 | P0 | 没有真实会话，就无法验证记忆和上下文 |
| 2 | Context Manifest 与 Receipt | P0 | 它是上下文可见和后续压缩审计的共同基础 |
| 3 | Memory Candidate 与 Inbox | P0 | 在上下文来源可追踪后建立可控长期记忆 |
| 4 | Compression Record 与恢复摘要 | P0 | 使用已有上下文和记忆结构完成长会话闭环 |
| 5 | Session 恢复与整体稳定性 | P0 | 确保三个核心能力在重启和异常后仍然可信 |

## 14. 开发顺序与时间

估算前提：一名开发者全职投入，熟悉 React 和 TypeScript，首次系统开发 Electron 与 Agent Runtime。时间为有效工作日。

### 第一步：最小桌面聊天闭环，4 至 6 天

设计范围：

- Electron 桌面应用可以启动。
- 完成火山引擎方舟配置。
- 创建、保存和切换 Session。
- 用户可以发送消息。
- 模型回答可以流式展示。
- 用户可以停止生成和重试。
- 应用重启后会话仍然存在。

完成信号：用户可以连续进行多轮对话，关闭应用后重新打开仍能恢复聊天记录。

### 第二步：上下文可见，6 至 8 天

设计范围：

- 每轮请求生成 Context Manifest。
- 最终请求生成 Context Receipt。
- 区分 Included、Excluded 和 Compacted。
- 展示上下文分类和 Token 估算。
- 每条模型回答都能打开对应回执。
- 回执与真实请求保持同源。

完成信号：任意一条模型回答都能准确说明本轮模型实际看到了什么。

### 第三步：记忆可见，6 至 8 天

设计范围：

- 从对话生成 Memory Candidate。
- Memory Inbox 展示来源和建议理由。
- 用户可以接受、编辑、拒绝和稍后处理。
- Active Memory 可以在后续对话中被召回。
- 被召回的记忆出现在 Context Receipt 中。
- 长期记忆可以查看、编辑、归档和导出。

完成信号：没有任何长期记忆可以在缺少来源或用户接受的情况下生效。

### 第四步：压缩可审计，6 至 9 天

设计范围：

- 展示上下文容量状态。
- 支持手动和自动压缩。
- 生成结构化恢复摘要。
- 生成 Compression Record。
- 展示 Kept、Summarized 和 Removed。
- 支持从摘要跳回原始消息。
- 压缩后的请求明确引用恢复摘要。

完成信号：压缩前后差异完全可见，压缩后的会话仍能保持原有主题、决定和约束。

### 第五步：稳定性与验收，5 至 7 天

设计范围：

- 流式中断和请求失败可恢复。
- 应用重启后恢复 Session、Memory 和 Compression Record。
- 上下文过长不会导致会话不可继续。
- 本地数据可以导出和删除。
- 完成关键流程测试。
- 形成可安装的 macOS 应用。

完成信号：新安装的应用能够稳定完成一段长会话，并完整展示记忆、上下文和压缩历史。

### 总体时间

| 目标 | 时间估算 |
|---|---|
| 最小可聊天版本 | 1 至 1.5 周 |
| 上下文与记忆闭环 | 3 至 4.5 周 |
| 完整核心版本 | 5.5 至 7.5 周 |

## 15. 验收标准

### 15.1 基础聊天

- 可以配置并连接火山引擎方舟模型。
- 可以创建、切换、删除和恢复 Session。
- 可以正常流式输出、停止和重试。
- 应用重启不会丢失已完成的消息。

### 15.2 记忆可见

- 每条 Active Memory 都有原始来源。
- 未经用户接受的 Candidate 不会自动成为 Active Memory。
- 用户可以查看、修改、拒绝和归档记忆。
- 被召回的记忆一定出现在对应 Context Receipt 中。
- 用户删除或归档记忆后，后续请求不再自动使用它。

### 15.3 上下文可见

- 每次模型请求都有 Context Manifest。
- 每次模型回答都有 Context Receipt。
- Receipt 由最终请求产生，与真实发送内容一致。
- Included、Excluded 和 Compacted 状态清晰可查。
- 用户可以看到上下文类别、来源和 Token 估算。
- 未使用记忆时，Receipt 明确显示本轮未使用长期记忆。

### 15.4 压缩可审计

- 每次压缩都有 Compression Record。
- 用户能看到压缩前后的 Token 估算。
- 用户能区分 Kept、Summarized 和 Removed 内容。
- 用户能从摘要回到原始消息。
- 压缩后仍保留对话主题、已确认决定、约束和未解决问题。
- 使用恢复摘要的请求会在 Context Receipt 中明确标记。

### 15.5 数据与稳定性

- Session、Memory、Receipt 和 Compression Record 在重启后仍然存在。
- 请求失败不会造成用户消息丢失。
- 上下文超过限制时能够进入压缩流程，而不是让 Session 永久失效。
- 用户能够导出记忆和会话。
- 用户能够删除全部本地数据。

## 16. 当前版本完成标准

当以下流程可以稳定完成时，Rondo Loop 当前版本才算完成：

1. 用户配置火山引擎方舟并开始聊天。
2. 每轮回答都能查看准确的 Context Receipt。
3. 对话中产生的信息先进入 Memory Inbox。
4. 用户接受的记忆能够在后续对话中召回。
5. 召回过程能够在 Context Receipt 中看到。
6. 长会话触发压缩后生成完整 Compression Record。
7. 用户能够确认压缩保留、摘要和删除了什么。
8. 应用重启后仍能继续原 Session。

Rondo Loop 当前版本的判断标准不是功能数量，而是这三个问题是否真正解决：

> 记忆是否可见？  
> 上下文是否可见？  
> 压缩是否可审计？

## 17. v0.2 编程智能体扩展

### 17.1 核心问题

v0.1 的 Rondo Loop 是一个增强版 Chatbox：模型只能输出文字，用户自己动手。

v0.2 要解决的问题是：让模型长出"手"。

具体来说，v0.2 要实现：

1. 模型能自主创建、读取、修改、删除文件。
2. 模型能自主执行终端命令（npm install、npm run dev 等）。
3. 用户能在 UI 中看到模型创建了哪些文件、跑了什么命令、结果是什么。
4. 上述工具调用的过程和结果自动进入已有的上下文、记忆和压缩体系。

v0.2 不包含：浏览器内嵌预览、多模型切换、远程代码执行、Git 操作。这些留给后续版本。

### 17.2 与 v0.1 的关系

v0.2 是 v0.1 的增量扩展，不修改已有功能：

- Agent Loop 中的文字输出仍然走现有的流式推送机制。
- 工具调用的结果作为消息存入 SQLite，进入已有的消息历史。
- 上下文组装时，工具调用消息和普通对话消息一起纳入 Context Manifest 和 Receipt。
- 记忆提取覆盖工具调用产生的对话。
- 压缩对工具调用产生的长文本（如命令输出）同样生效。

### 17.3 工具集设计

#### 设计原则

工具集参考 Claude Code / Codex 的实现方式，遵循三个原则：

1. **少即是多** — 工具数量少，每个工具职责清晰。模型不需要学一堆工具，而是用少数几个灵活工具覆盖大部分场景。
2. **结构化反馈** — 工具执行后的返回值不是"success/error"，而是结构化的上下文信息，让模型能基于反馈决定下一步。
3. **原生 function calling** — 工具定义通过方舟 API 的 `tools` 参数传递（JSON Schema），不在 system prompt 里用自然语言描述。

#### 工具列表

v0.2 只需要 5 个工具：

| 工具名 | 职责 | 参数 |
|---|---|---|
| `write_file` | 创建或覆盖文件 | `path` (string), `content` (string) |
| `read_file` | 读取文件内容 | `path` (string) |
| `str_replace` | 精确局部替换 | `path` (string), `old_str` (string), `new_str` (string) |
| `list_directory` | 列出目录结构 | `path` (string) |
| `bash` | 执行终端命令 | `command` (string), `timeout` (number, 可选, 默认 120) |

为什么是这 5 个：

- `write_file` 而非 `create_file` + `edit_file`：新建和全文覆盖用同一个工具，模型传完整内容即可。如果文件已存在就是覆盖，不存在就是创建。
- `str_replace` 独立出来：局部修改是高频操作，不需要重写整个文件。比 `write_file` 省 token。
- `read_file` + `list_directory` 分开：读单个文件和浏览目录是不同意图。
- `bash` 一个工具替代 `run_command` + `start_process` + `stop_process` + `get_process_status` 四个工具。模型通过 bash 语法自然区分前台/后台运行（`npm run dev &`）。

#### 工具定义（方舟 API tools 参数格式）

```json
[
  {
    "type": "function",
    "function": {
      "name": "write_file",
      "description": "Create a new file or completely overwrite an existing file with the given content.",
      "parameters": {
        "type": "object",
        "properties": {
          "path": { "type": "string", "description": "Relative path from workspace root, e.g. 'src/App.tsx'" },
          "content": { "type": "string", "description": "The full content to write to the file" }
        },
        "required": ["path", "content"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "read_file",
      "description": "Read the complete content of a file. Returns the file content and metadata.",
      "parameters": {
        "type": "object",
        "properties": {
          "path": { "type": "string", "description": "Relative path from workspace root" }
        },
        "required": ["path"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "str_replace",
      "description": "Replace a specific string in a file. The old_str must appear exactly once in the file.",
      "parameters": {
        "type": "object",
        "properties": {
          "path": { "type": "string", "description": "Relative path from workspace root" },
          "old_str": { "type": "string", "description": "The exact string to replace. Must be unique in the file." },
          "new_str": { "type": "string", "description": "The replacement string" }
        },
        "required": ["path", "old_str", "new_str"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "list_directory",
      "description": "List all files and directories at the given path. Returns a tree structure.",
      "parameters": {
        "type": "object",
        "properties": {
          "path": { "type": "string", "description": "Relative path from workspace root. Use '.' for root." }
        },
        "required": ["path"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "bash",
      "description": "Execute a bash command. Returns exit code and output. For long-running commands like 'npm run dev', append '&' to run in background.",
      "parameters": {
        "type": "object",
        "properties": {
          "command": { "type": "string", "description": "The bash command to execute" },
          "timeout": { "type": "number", "description": "Timeout in seconds. Default 120." }
        },
        "required": ["command"]
      }
    }
  }
]
```

#### 工具执行反馈设计

工具执行后的返回值直接影响模型下一步决策。每个工具的返回格式如下：

**write_file 成功：**
```
File written: src/App.tsx (45 lines, 1.2KB)
Created directory: src/
```

**write_file 覆盖已有文件：**
```
File overwritten: src/App.tsx (45 lines, 1.2KB)
Previous size: 0.8KB
```

**read_file 成功：**
```
File: src/App.tsx
Size: 1.2KB, 45 lines

<file content here>
```

**read_file 文件不存在：**
```
Error: File not found: src/index.tsx
Available files in src/:
  - App.tsx
  - main.tsx
  - index.css
```

**str_replace 成功：**
```
Replaced in src/App.tsx (1 occurrence)
File size: 1.3KB (was 1.2KB)
```

**str_replace 匹配 0 次：**
```
Error: old_str not found in src/App.tsx
Hint: Check for whitespace or indentation differences.
```

**str_replace 匹配 2+ 次（不唯一）：**
```
Error: old_str matches 3 locations in src/App.tsx
Please provide a longer, more unique old_str that includes surrounding context.
```

**bash 成功：**
```
Command: npm install
Exit code: 0

added 312 packages in 8s
```

**bash 失败：**
```
Command: npm run dev
Exit code: 1

Error output:
ERROR in ./src/App.tsx
Module not found: 'react'
  3 | import React from 'react'
```

**bash 输出超长（截断）：**
```
Command: npm run build
Exit code: 1

Output (truncated, showing first 5000 and last 2000 chars):

<first 5000 chars of output>

... (3000 chars truncated) ...

<last 2000 chars of output>
```

**bash 超时：**
```
Command: npm run dev
Timed out after 120s (process was running in foreground)
Partial output:
<output so far>
Note: If this is a long-running process like a dev server, append '&' to run it in background.
```

**bash 危险命令拦截：**
```
Error: Command blocked by safety policy.
Reason: 'rm -rf /' is not allowed.
```

#### 安全设计

**路径校验（所有文件操作工具）：**

1. 用户输入的 path 是相对于工作区根目录的相对路径
2. 执行前 `resolve(root, path)` 得到绝对路径
3. 检查绝对路径是否以 `root + path.sep` 开头
4. 不满足则拒绝，返回错误

**bash 命令安全：**

1. 检测到以下模式直接拒绝：`rm -rf /`、`sudo`、`chmod 777`、`dd if=`、`mkfs`、`:(){:|:&};:`
2. 命令执行有超时（默认 120 秒），超时 kill 进程
3. 输出超过 10000 字符时截断（保留头 5000 + 尾 2000 + 截断提示）
4. 后台进程（`&` 结尾）不超时，但应用退出时全部清理
5. 所有子进程记录在 `Map<sessionId, ChildProcess[]>` 中，停止生成时 kill 全部

#### 进程管理（bash 工具内置）

bash 工具通过命令本身区分前台/后台，不需要单独的进程管理工具：

- `npm install` — 前台执行，等待完成，返回 exit code + output
- `npm run dev &` — 后台执行，立即返回 `Background process started (pid: 12345)`
- `npm run dev` — 前台执行，120 秒后超时，返回部分输出 + 提示"如果是 dev server，请加 &"
- `kill 12345` — 模型自己用 bash kill 后台进程
- 应用退出或用户停止生成时，所有后台进程自动 kill

### 17.4 工作区设计

每个 Session 绑定一个工作区目录：

```
~/Documents/RondoLoop/workspace/
  +-- {sessionId}/          # 工作区根目录
      +-- package.json
      +-- src/
      +-- public/
      +-- ...
```

创建 Session 时不自动创建目录。模型第一次调用 write_file 时，如果目录不存在则自动创建（`mkdirSync(recursive: true)`）。

切换 Session 时，工作区目录自动切换。每个 Session 的文件互相隔离。

### 17.5 Agent Loop 设计

Agent Loop 是 v0.2 的核心。它替代现有的 `streamChat` 单次调用，改为循环调用直到任务完成。

#### 执行流程

```
用户发送消息
  |
  +-> 组装上下文（system prompt + 工具列表 + 消息历史 + 记忆 + 恢复摘要）
  |
  +-> 调用方舟 API（stream=true, tools=[5个工具定义]）
  |
  +-> 流式接收响应
  |     |
  |     +-- 文字内容 -> 推送 chat:chunk 到前端（复用现有机制）
  |     |
  |     +-- tool_call -> 解析工具名和参数
  |           |
  |           +-- 推送 tool:start 到前端（显示"正在执行 write_file: src/App.tsx"）
  |           |
  |           +-- 执行工具
  |           |     |
  |           |     +-- 文件操作：同步执行，立即返回
  |           |     |
  |           |     +-- bash 前台命令：spawn，等待完成或超时
  |           |     |     +-- stdout/stderr 实时推送 tool:output 到前端
  |           |     |
  |           |     +-- bash 后台命令：spawn，立即返回 pid
  |           |
  |           +-- 推送 tool:done 到前端（显示结构化结果）
  |           |
  |           +-- 把 tool result 加入消息历史（role: 'tool', content: 结构化反馈）
  |
  +-> 模型是否继续调用工具？
  |     |
  |     +-- 是 -> 回到"调用方舟 API"（循环）
  |     |
  |     +-- 否 -> Agent 循环结束，推送 chat:done
  |
  +-> 触发记忆提取（复用现有机制）
  +-> 触发压缩检查（复用现有机制）
```

#### 循环终止条件

- 模型返回的内容中没有 tool_calls（模型认为任务完成了）
- 达到最大循环次数（默认 25 次，防止无限循环）
- 用户点击停止
- 发生不可恢复的错误（如 API key 失效）

#### 与现有流式机制的集成

Agent Loop 中的文字输出复用现有的 `chat:chunk` 事件。工具调用的状态通过 3 个新事件推送：

| 事件 | 时机 | 数据 |
|---|---|---|
| `tool:start` | 工具开始执行 | sessionId, toolName, args 摘要 |
| `tool:output` | bash 命令有新输出 | sessionId, output chunk |
| `tool:done` | 工具执行完成 | sessionId, toolName, result（结构化反馈） |

### 17.6 UI 变化

#### 布局

v0.2 在现有三栏基础上增加底部面板：

```
+----------+------------------------------+----------+
|          |  对话区                       |  文件树   |
|  会话     |  (文字 + 工具调用卡片)          |          |
|  列表     |                              |          |
|          |                              |          |
|          +------------------------------+          |
|          |  终端输出面板（可折叠）          |          |
+----------+------------------------------+----------+
```

底部面板默认折叠。模型执行 bash 命令时自动展开。

#### 对话区新增：工具调用卡片

在对话区中，工具调用不是纯文字，而是结构化的卡片。每张卡片包含：

**文件操作卡片：**
- 工具图标 + 操作类型（write / read / replace / list）
- 文件路径
- 执行状态：转圈（执行中）→ 绿色对勾（成功）/ 红色叉（失败）
- 成功后显示：行数、大小
- 失败后显示：错误原因

**bash 命令卡片：**
- 终端图标
- 完整命令（等宽字体）
- 执行状态：转圈 → 退出码（0 绿色 / 非 0 红色）
- 点击展开：显示完整输出（支持 ANSI 颜色）
- 后台命令显示：`Background (pid: 12345)`

#### 文件树

Inspector 右侧面板，递归展示工作区文件结构：

- 文件夹可折叠/展开
- 点击文件在底部面板显示内容（只读）
- 模型创建/修改/删除文件后文件树自动刷新（`fs.watch` 监听变更）

#### 终端输出面板

底部可折叠面板，显示 bash 命令的实时输出：

- 模型执行命令时自动展开
- 支持 ANSI 颜色码渲染
- 多条命令的输出按时间顺序排列
- 可手动折叠

### 17.7 System Prompt 设计

Agent 模式下不再在 system prompt 里描述工具（工具通过 API tools 参数传递）。System prompt 只包含角色定义和工作规则：

```
你是 Rondo Loop，一个编程智能体。你可以通过工具操作文件系统和执行命令来完成用户的编程任务。

工作规则：
1. 先理解需求，再动手。如果需求不明确，先问用户。
2. 创建文件时给出完整文件内容，不要省略。
3. 修改已有文件时，优先使用 str_replace 而不是重写整个文件。
4. 执行命令后检查输出，有报错就修复。
5. 不要一次创建太多文件，分步骤来，每步检查结果。
6. 长运行命令（如 dev server）用 & 放到后台。
7. 任务完成后用文字告诉用户结果和如何使用。
```

这个 system prompt 会和 v0.1 的记忆块、恢复摘要块拼接在一起，作为完整的 system prompt 发给模型。

### 17.8 v0.2 开发顺序

v0.2 分为四步实施，每步有明确的交付物和验收标准。

#### 第六步：Agent Loop + 文件操作工具

**目标：** 让模型能创建、读取、修改文件。

**交付内容：**
1. `src/main/workspace/index.ts` — 工作区路径管理 + 安全校验
2. `src/main/agent/tools/index.ts` — 工具注册表（工具名 → schema + execute 函数）
3. `src/main/agent/tools/file.ts` — write_file、read_file、str_replace、list_directory 四个文件工具
4. `src/main/agent/loop.ts` — Agent Loop（while 循环调用方舟 API + tools 参数，解析 tool_calls，执行后把 result 加回消息历史）
5. `src/main/ipc/index.ts` 修改 — 新增 `agent:run` IPC handler，替代 `chat:send`（保留 chat:send 用于纯对话模式）
6. `src/preload/index.ts` 修改 — 暴露 `agent.run` API + `tool:start`、`tool:output`、`tool:done` 事件监听
7. 方舟 API 调用修改 — `streamChat` 支持 `tools` 参数，解析 `tool_calls` 响应

**验收标准：**
- 用户说"创建一个 index.html，内容是 Hello World"，模型调用 write_file 创建文件
- 用户说"读一下 package.json"，模型调用 read_file 返回内容
- 用户说"把 App.tsx 里的 useState 改成 useReducer"，模型调用 str_replace 修改文件
- 用户说"列一下 src 目录"，模型调用 list_directory 返回文件列表
- 文件操作被限制在工作区目录内，`../` 越界被拒绝
- str_replace 匹配 0 次或 2+ 次时返回明确错误
- Agent Loop 在模型不再调用工具时正常结束

#### 第七步：bash 命令执行工具

**目标：** 让模型能执行终端命令。

**交付内容：**
1. `src/main/agent/tools/bash.ts` — bash 工具实现（spawn + 超时 + 输出截断 + 危险命令拦截 + 后台进程管理）
2. `src/main/agent/process-manager.ts` — 子进程追踪（Map<sessionId, ChildProcess[]>），停止生成时 kill 全部，应用退出时 kill 全部
3. IPC 事件 — `tool:output` 事件推送 stdout/stderr 到前端
4. 工具注册表更新 — 注册 bash 工具

**验收标准：**
- 用户说"初始化一个 Node 项目"，模型调用 bash 执行 `npm init -y`
- 用户说"安装 react"，模型调用 bash 执行 `npm install react react-dom`
- 用户说"跑起来"，模型调用 bash 执行 `npm run dev &`，返回 pid
- `npm install` 等待完成，返回 exit code 和输出
- `npm run dev` 不加 `&` 时 120 秒后超时，返回部分输出 + 提示
- `rm -rf /` 被拦截，返回安全错误
- 输出超过 10000 字符时截断
- 用户点击停止时，所有子进程被 kill

#### 第八步：工具调用展示 + 文件树

**目标：** 让用户看到模型在做什么。

**交付内容：**
1. `src/renderer/src/components/ToolCallBlock.tsx` — 工具调用卡片组件
   - 文件操作卡片：图标 + 操作类型 + 路径 + 状态 + 结果摘要
   - bash 命令卡片：终端图标 + 命令 + 退出码 + 可展开输出
2. `src/renderer/src/components/FileTree.tsx` — 文件树组件
   - 递归渲染目录结构
   - 文件夹折叠/展开
   - 点击文件显示内容
   - `fs.watch` 监听变更自动刷新
3. `src/renderer/src/store/index.ts` 修改 — 新增 toolCalls 状态（当前执行中的工具调用列表）+ 事件监听
4. `src/renderer/src/components/ChatView.tsx` 修改 — 在消息流中渲染 ToolCallBlock

**验收标准：**
- 模型调用 write_file 时，对话区出现卡片显示"正在创建 src/App.tsx"
- 文件创建成功后，卡片变为绿色对勾 + "45 lines, 1.2KB"
- 模型调用 bash 时，卡片显示完整命令
- 命令执行中，卡片下方实时显示输出
- 文件树随模型创建文件自动更新
- 点击文件树中的文件，底部面板显示文件内容
- 多个工具调用按顺序排列，用户能看清整个执行流程

#### 第九步：底部终端面板

**目标：** 让用户看到完整的命令输出。

**交付内容：**
1. `src/renderer/src/components/TerminalPanel.tsx` — 底部终端面板
   - 可折叠/展开
   - 模型执行 bash 时自动展开
   - ANSI 颜色码渲染
   - 多条命令输出按时间排列
   - 可清空
2. `src/renderer/src/App.tsx` 修改 — 布局增加底部面板区域
3. 布局调整 — 底部面板高度可拖动调整（最小 100px，最大 400px）

**验收标准：**
- 模型执行 `npm install` 时，底部面板自动展开，实时显示安装进度
- ANSI 颜色码正确渲染（红色错误、绿色成功等）
- 面板可手动折叠/展开
- 面板高度可拖动调整
- 多条命令的输出不混淆，有分隔
- 用户可点击"清空"清除所有输出

### 17.9 v0.2 验收标准

完成信号：用户说"帮我创建一个 React Todo 应用"，模型能自主完成以下全部步骤：

1. 调用 bash 执行 `npm create vite@latest todo-app -- --template react-ts`
2. 调用 bash 执行 `cd todo-app && npm install`
3. 调用 read_file 读取 App.tsx
4. 调用 write_file 写入 Todo 组件代码
5. 调用 write_file 创建 TodoItem.tsx
6. 调用 str_replace 修改 App.css
7. 调用 bash 执行 `npm run dev &` 启动开发服务器
8. 返回文字告诉用户"项目已创建，dev server 在 http://localhost:5173 运行"

在这个过程中：
- 对话区显示每一步的工具调用卡片
- 文件树实时更新
- 终端面板显示命令输出
- 用户可以随时点击停止中断
- 工具调用结果进入 Context Receipt
- Agent Loop 在 8 步后自然结束（模型不再调用工具）

### 17.10 v0.2 不包含

以下功能留给后续版本，不在 v0.2 中实现：

- 浏览器内嵌预览（webview 加载 localhost）
- 多模型切换
- Git 操作（commit、push、pull）
- 远程代码执行（沙箱 / Docker）
- 代码补全 / Tab 补全
- 多文件同时编辑
- 项目模板选择
- MCP 协议支持

## 18. v0.3 真正的编程智能体

> 实现状态：已完成（第十至十三步全部落地，`pnpm build` 通过）。

### 18.1 v0.2 的问题

v0.2 让模型长出了"手"（文件工具 + bash），但它仍然只是一个"玩具级"编程智能体，和 Claude Code / Codex / OpenCode 这类真正可用的编程智能体相比，缺了三块地基：

1. **工作目录是被系统指定的，不是用户选的。**
   当前工作区被写死为 `~/Documents/RondoLoop/workspace/{sessionId}`（见 `src/main/workspace/index.ts`）。用户无法打开自己电脑上已有的项目文件夹让 Agent 在里面工作。真正的编程智能体必须能"在用户指定的任意项目目录里干活"——这是 Claude Code `cd 到项目目录再启动`、Codex `打开一个 repo` 的核心前提。

2. **只有一种执行方式：闷头循环。**
   当前 `runAgentLoop`（`src/main/agent/loop.ts`）是单一的 ReAct 循环——模型收到消息后一路调用工具直到自己认为完成，中间没有"先规划、再执行"的环节，用户也无法在动手前审阅思路。对复杂任务（多文件重构、搭项目脚手架），这种"边想边做"容易跑偏、难以中途纠偏。

3. **用户对执行过程缺少控制。**
   一旦开始，用户只能"停止"，不能"改计划""跳过某一步""让它先给方案我确认"。

v0.3 要补齐这三块：**可打开的工作目录** + **双模式（编码 / 计划）** + **执行过程可控**。

v0.3 不改变 v0.1 / v0.2 已有的记忆、上下文、压缩三大能力，只在"如何选工作区、如何驱动 Agent"这两层做增强。

### 18.2 核心目标

> 用户打开自己电脑上的一个项目文件夹，选择"编码模式"或"计划模式"，然后像用 Claude Code 一样，让 Agent 在这个真实目录里读代码、改代码、跑命令，全过程可见、可审、可中断。

三条硬指标：

1. 用户能通过"打开文件夹"选择任意本地目录作为当前 Session 的工作区，Agent 的所有文件与命令操作都发生在这个目录内。
2. Agent 有两种可切换的运行模式：
   - **编码模式（Code Mode）**：ReAct 循环，边想边做，适合明确的小任务。
   - **计划模式（Plan Mode）**：先产出结构化计划 → 用户确认 → 按计划分步执行，适合复杂任务。
3. 执行过程中用户可以停止、可以在计划模式下审阅/编辑计划、可以看到当前执行到计划的哪一步。

### 18.3 工作目录设计（Workspace 重构）

#### 18.3.1 从"系统托管目录"到"用户打开的目录"

v0.2 的工作区模型（一个 Session 一个隐藏目录）保留为**默认工作区**，但新增"打开外部文件夹"能力。每个 Session 记录自己绑定的工作区根目录。

工作区有两种来源：

| 来源 | 路径 | 使用场景 |
|---|---|---|
| Managed（托管，默认） | `~/Documents/RondoLoop/workspace/{sessionId}` | 用户没有现成项目，让 Agent 从零创建 |
| External（外部，用户打开） | 用户通过系统对话框选择的任意目录 | 用户已有项目，让 Agent 在里面工作 |

#### 18.3.2 数据结构变更

在 `sessions` 表（`src/main/database/schema.ts`）新增两个字段：

```ts
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  // v0.3 新增
  workspacePath: text('workspace_path'),        // null = 使用托管默认目录；否则为用户打开的绝对路径
  agentMode: text('agent_mode').notNull().default('code'), // 'code' | 'plan'
})
```

迁移策略：`workspacePath` 允许为 null，旧 Session 读到 null 时回退到 `~/Documents/RondoLoop/workspace/{sessionId}`，无需数据迁移脚本。启动时用 `ALTER TABLE ... ADD COLUMN`（若列不存在）保证向后兼容。

#### 18.3.3 workspace 模块重构

`src/main/workspace/index.ts` 的 `getSessionWorkspace(sessionId)` 改为：

```ts
export function getSessionWorkspace(sessionId: string): string {
  const session = getSession(sessionId)
  // 用户打开了外部目录 → 用它
  if (session?.workspacePath) {
    if (!existsSync(session.workspacePath)) {
      throw new Error(`工作目录不存在或已被删除：${session.workspacePath}`)
    }
    return session.workspacePath
  }
  // 否则回退到托管目录
  const dir = join(WORKSPACE_ROOT, sessionId)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}
```

`resolveSafePath` 逻辑保持不变——无论工作区根目录是托管的还是用户打开的，所有文件操作仍然被限制在这个根目录内，`../` 越界一律拒绝。这一点是安全底线，不能因为"用户打开了外部目录"就放开。

#### 18.3.4 打开文件夹的 IPC

新增 IPC handler（`src/main/ipc/index.ts`）：

```ts
// 弹出系统目录选择框，把选中目录绑定到 Session
ipcMain.handle('workspace:openFolder', async (event, sessionId: string) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
    title: '选择工作目录',
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const path = result.filePaths[0]
  updateSession(sessionId, { workspacePath: path })
  return { canceled: false, path }
})

// 恢复到托管默认目录
ipcMain.handle('workspace:useManaged', (_event, sessionId: string) => {
  updateSession(sessionId, { workspacePath: null })
  return { path: join(WORKSPACE_ROOT, sessionId) }
})

// 返回当前工作区信息（供 UI 展示"当前在哪个目录工作"）
ipcMain.handle('workspace:current', (_event, sessionId: string) => {
  const session = getSession(sessionId)
  return {
    path: getSessionWorkspace(sessionId),
    isExternal: !!session?.workspacePath,
  }
})
```

`preload/index.ts` 的 `workspace` 命名空间新增 `openFolder`、`useManaged`、`current` 三个方法。

#### 18.3.5 UI 变化

- 会话头部/文件树顶部显示当前工作目录路径（外部目录显示完整路径，托管目录显示"托管工作区"）。
- 一个"打开文件夹"按钮（文件夹图标），点击触发 `workspace:openFolder`。
- 打开外部目录后，文件树立即刷新为该目录内容。
- 外部目录场景下，文件树需要能处理大型项目：默认折叠、懒加载子目录、过滤 `node_modules`/`.git`/`dist` 等（沿用 v0.2 文件树的过滤规则，节点上限从 500 提升到按需加载）。

#### 18.3.6 大目录的安全提示

用户打开外部目录时，如果目录内检测到 `.git`，在首次 Agent 执行前给一个轻量提示："Agent 将直接修改此目录内的文件。建议先提交或备份。" 不强制，但要有知情权。这条对应 §safety 里"影响用户已有工作"的原则。

### 18.4 双模式设计（Code Mode / Plan Mode）

#### 18.4.1 两种模式的本质区别

| 维度 | 编码模式 Code Mode | 计划模式 Plan Mode |
|---|---|---|
| 驱动方式 | 单一 ReAct 循环，边想边做 | 先规划 → 确认 → 按步执行 |
| 首次响应 | 直接开始调用工具 | 先产出一份结构化计划，**不动任何文件** |
| 用户介入点 | 只能中途停止 | 计划产出后可审阅/编辑/批准/驳回 |
| 适用任务 | 明确的小改动、单文件、快速问答式操作 | 多文件、搭脚手架、重构、需要先对齐思路 |
| 参考对象 | Codex 的 auto 执行 | Claude Code 的 Plan Mode |

模式是 Session 级别的选择（存 `sessions.agentMode`），也允许在输入框旁临时切换（切换只影响下一次发送）。

#### 18.4.2 编码模式（Code Mode）

编码模式基本就是 v0.2 现有的 `runAgentLoop`，保持不变：

```
用户消息 → 组装上下文 → 调用 API(tools) → 有 tool_calls 就执行 → 结果喂回 → 循环 → 无 tool_calls 时结束
```

唯一增强：在 system prompt 里明确告诉模型"你处于编码模式，可以直接动手，但每步动手后要检查结果"。

#### 18.4.3 计划模式（Plan Mode）

计划模式引入一个独立的两阶段流程：**Planning 阶段**和 **Execution 阶段**。

**阶段一：Planning（只读，不改文件）**

1. 用户发送消息，附带 `mode: 'plan'`。
2. 组装上下文时，system prompt 切换为**计划模式提示词**，并且**只提供只读工具**（`read_file`、`list_directory`、`bash` 但限制为只读命令白名单，如 `ls`/`cat`/`grep`/`git status`）。写类工具（`write_file`/`str_replace`/`delete_file`）在此阶段**不注册**，从物理上保证 Planning 阶段不会改动文件。
3. 模型可以读文件、看目录结构来理解现状，最终**必须调用一个新的结构化工具 `submit_plan`** 产出计划，而不是直接改代码。

新增工具 `submit_plan`：

```json
{
  "type": "function",
  "function": {
    "name": "submit_plan",
    "description": "Submit a step-by-step plan for the user to review before execution. Call this instead of modifying files when in plan mode.",
    "parameters": {
      "type": "object",
      "properties": {
        "summary": { "type": "string", "description": "One-paragraph summary of what you will do and why." },
        "steps": {
          "type": "array",
          "description": "Ordered list of concrete steps.",
          "items": {
            "type": "object",
            "properties": {
              "title": { "type": "string", "description": "Short title of the step" },
              "detail": { "type": "string", "description": "What this step does, which files/commands are involved" },
              "kind": { "type": "string", "enum": ["create", "edit", "delete", "command", "check"], "description": "Type of action" }
            },
            "required": ["title", "detail", "kind"]
          }
        },
        "risks": { "type": "string", "description": "Any risks, assumptions, or things the user should confirm." }
      },
      "required": ["summary", "steps"]
    }
  }
}
```

4. `submit_plan` 被调用后，Planning 阶段结束。计划**不进入模型历史继续执行**，而是通过新事件 `plan:ready` 推送给前端，等待用户操作。

**用户对计划的操作：**

- **批准（Approve）**：进入 Execution 阶段。
- **编辑后批准（Edit & Approve）**：用户可修改计划文本（增删步骤、改描述），改完再批准。
- **驳回并重新规划（Reject & Replan）**：用户给出反馈意见，回到 Planning 阶段重新产出计划。
- **切到编码模式直接执行**：放弃分步，转 Code Mode 一把梭。

**阶段二：Execution（按计划执行）**

1. 用户批准后，前端把（可能被编辑过的）计划通过 `agent:executePlan` 发回主进程。
2. Execution 阶段使用**完整工具集**（含写类工具），system prompt 注入已批准的计划全文，指令模型"严格按此计划逐步执行，每完成一步汇报进度"。
3. 执行仍然走 ReAct 循环，但增加**步骤进度追踪**：
   - 模型每开始/完成一个计划步骤，通过 `plan:progress` 事件推送 `{ stepIndex, status: 'running' | 'done' | 'failed' }`。
   - 实现方式：在工具集里再加一个轻量工具 `mark_step`（模型主动汇报当前步骤索引），或由 loop 根据步骤标题做启发式匹配。优先用 `mark_step` 显式汇报，更可靠。
4. 全部步骤完成后，结束循环，推送 `chat:done`。

#### 18.4.4 计划模式的 system prompt

Planning 阶段：

```
你是 Rondo Loop 编程智能体，当前处于【计划模式 - 规划阶段】。

在这个阶段你【只能读，不能改】。你可以用 read_file、list_directory、只读的 bash 命令来了解项目现状。

你的唯一产出是调用 submit_plan 工具，给出一份清晰的分步计划。不要试图直接创建或修改文件——写类工具在这个阶段不可用。

计划要求：
1. 先充分了解现状（读关键文件、看目录结构）再规划。
2. 每一步要具体：涉及哪个文件、做什么改动、跑什么命令。
3. 步骤之间有合理顺序，前置依赖在前。
4. 指出风险、假设和需要用户确认的地方。
```

Execution 阶段：

```
你是 Rondo Loop 编程智能体，当前处于【计划模式 - 执行阶段】。

用户已批准以下计划，请严格按计划逐步执行：

<批准的计划全文>

执行规则：
1. 按计划顺序执行，每开始一步先调用 mark_step 标记当前步骤。
2. 每完成一步检查结果，有报错先修复再继续。
3. 如果发现计划有问题必须偏离，先用文字说明原因再调整。
4. 全部完成后用文字总结做了什么、如何验证。
```

#### 18.4.5 loop.ts 重构

`runAgentLoop` 增加 `mode` 与 `phase` 参数，工具集按阶段动态裁剪：

```ts
export type AgentMode = 'code' | 'plan'
export type AgentPhase = 'planning' | 'execution' // 仅 plan 模式用到

export async function runAgentLoop(
  config: ArkConfig,
  sessionId: string,
  messages: AgentMessage[],
  callbacks: AgentCallbacks,
  options: { mode: AgentMode; phase?: AgentPhase; approvedPlan?: Plan },
  signal?: AbortSignal
): Promise<void>
```

工具集选择逻辑：

```ts
function toolsForPhase(mode: AgentMode, phase?: AgentPhase): ToolDefinition[] {
  if (mode === 'plan' && phase === 'planning') {
    // 只读工具 + submit_plan
    return [read_file, list_directory, bash_readonly, submit_plan]
  }
  // code 模式，或 plan 模式的执行阶段：完整工具集（execution 阶段额外含 mark_step）
  return [...allTools, ...(phase === 'execution' ? [mark_step] : [])]
}
```

`AgentCallbacks` 新增：

```ts
onPlanReady: (plan: Plan) => void       // planning 阶段模型调用 submit_plan 时触发
onStepProgress: (stepIndex: number, status: 'running' | 'done' | 'failed') => void
```

#### 18.4.6 Planning 阶段的只读 bash 白名单

Planning 阶段的 bash 工具用白名单限制，只允许非破坏性只读命令：

```
允许前缀：ls, cat, head, tail, grep, find, git status, git log, git diff, pwd, wc, tree, cat, echo, node -v, npm ls, npm view, which
其余命令一律拒绝，返回："规划阶段只能执行只读命令，请在此阶段用于了解项目现状。"
```

这样保证 Planning 阶段绝对不会产生副作用（不会 npm install、不会启动服务、不会删文件）。

### 18.5 IPC 与事件变更

#### 18.5.1 修改 `agent:run`

`agent:run` 签名从 `(sessionId, userMessage)` 改为 `(sessionId, userMessage, mode)`：

```ts
ipcMain.handle('agent:run', async (event, sessionId, userMessage, mode: 'code' | 'plan') => {
  // ... 组装上下文（复用现有逻辑）
  if (mode === 'plan') {
    // 只跑 planning 阶段，产出 plan 后停下等用户
    await runAgentLoop(config, sessionId, agentMessages, callbacks, { mode: 'plan', phase: 'planning' }, signal)
    // callbacks.onPlanReady 会推 plan:ready 事件
  } else {
    // code 模式：现有行为
    await runAgentLoop(config, sessionId, agentMessages, callbacks, { mode: 'code' }, signal)
  }
})
```

#### 18.5.2 新增 `agent:executePlan`

```ts
ipcMain.handle('agent:executePlan', async (event, sessionId, approvedPlan: Plan) => {
  // 组装上下文，注入 approvedPlan，跑 execution 阶段
  await runAgentLoop(config, sessionId, agentMessages, callbacks,
    { mode: 'plan', phase: 'execution', approvedPlan }, signal)
})
```

#### 18.5.3 新增前端事件

| 事件 | 时机 | 数据 |
|---|---|---|
| `plan:ready` | Planning 阶段产出计划 | `{ sessionId, plan: { summary, steps[], risks } }` |
| `plan:progress` | 执行阶段步骤状态变化 | `{ sessionId, stepIndex, status }` |
| `workspace:changed` | 工作目录切换 | `{ sessionId, path, isExternal }` |

`tool:start` / `tool:output` / `tool:done`（v0.2 已有）继续复用。

### 18.6 UI 变化

#### 18.6.1 模式切换器

输入框上方或旁边放一个模式切换（两段式 Toggle）：

```
[ 编码模式 ] [ 计划模式 ]
```

- 默认跟随 Session 的 `agentMode`，切换即时保存回 Session。
- 计划模式下输入框 placeholder 改为"描述你想完成的任务，我会先给出计划…"。

#### 18.6.2 计划卡片（Plan Card）

计划模式下，模型产出计划后，对话区渲染一张 Plan Card：

- 顶部：计划摘要（summary）。
- 中间：步骤列表，每步显示序号、kind 图标（create/edit/delete/command/check）、标题、详情（可折叠）。
- 风险区：risks 内容，黄色底提示。
- 底部操作栏：`批准执行` `编辑` `重新规划` 三个按钮。
- 编辑态：步骤可增删、可拖动排序、文本可改。
- 已批准后：卡片顶部显示"执行中"，每一步跟随 `plan:progress` 显示状态点（灰=未开始，转圈=进行中，绿勾=完成，红叉=失败）。

#### 18.6.3 工作目录条

文件树顶部新增一条工作目录信息条：

```
📁 /Users/xxx/projects/my-app          [打开文件夹] [用托管目录]
```

外部目录显示真实路径，托管目录显示"托管工作区（Session 私有）"。

### 18.7 v0.3 开发顺序

#### 第十步：可打开的工作目录

**目标：** 用户能打开任意本地文件夹作为 Session 工作区。

**交付内容：**
1. `schema.ts` 新增 `workspacePath`、`agentMode` 字段 + 启动时 `ALTER TABLE` 兼容旧库。
2. `queries.ts` 的 `updateSession` 支持写 `workspacePath` / `agentMode`。
3. `workspace/index.ts` 重构 `getSessionWorkspace`，支持外部目录 + null 回退托管目录；`resolveSafePath` 保持越界拦截。
4. IPC 新增 `workspace:openFolder` / `workspace:useManaged` / `workspace:current`。
5. `preload` 暴露对应方法。
6. UI：文件树顶部工作目录条 + "打开文件夹"按钮 + 切换后文件树刷新。

**验收标准：**
- 点"打开文件夹"能弹出系统目录选择框，选中后文件树显示该目录内容。
- Agent 在外部目录里 write_file / bash，文件真实写到该目录。
- `../` 越界在外部目录场景下同样被拒绝。
- 打开含 `.git` 的目录时给出备份提示。
- 切回"托管目录"后，文件树恢复为 Session 私有目录。
- 重启应用后 Session 仍记得上次打开的目录。

#### 第十一步：计划模式 - 规划阶段

**目标：** 计划模式下模型先产出结构化计划，不动文件。

**交付内容：**
1. 新增 `submit_plan` 工具定义 + Plan 类型。
2. `loop.ts` 重构：支持 `mode` / `phase`，按阶段裁剪工具集；planning 阶段只读工具 + submit_plan。
3. Planning 阶段 bash 只读白名单。
4. `agent:run` 增加 `mode` 参数；plan 模式跑 planning 后停下。
5. `plan:ready` 事件 + preload 监听。
6. UI：模式切换器 + Plan Card（只读展示 + 批准/编辑/重新规划按钮）。

**验收标准：**
- 计划模式下发消息，模型只读文件、不创建/修改任何文件，最终产出 Plan Card。
- Planning 阶段模型尝试写文件时，写类工具不存在（模型无法调用）。
- Planning 阶段 bash 执行 `npm install` 被拒绝，执行 `ls` / `git status` 正常。
- Plan Card 正确展示 summary / steps / risks。

#### 第十二步：计划模式 - 执行阶段

**目标：** 用户批准计划后按步执行，进度可见。

**交付内容：**
1. `mark_step` 工具 + `plan:progress` 事件。
2. `agent:executePlan` IPC，注入批准的计划全文跑 execution 阶段。
3. Plan Card 编辑态（增删步骤、排序、改文本）+ 批准/驳回逻辑。
4. 执行阶段步骤状态点实时更新。
5. 驳回重新规划：把用户反馈喂回 planning 阶段。

**验收标准：**
- 批准计划后，Agent 按计划逐步执行，每步在 Plan Card 上显示状态点。
- 编辑计划（删掉一步）后批准，Agent 不执行被删的步骤。
- 驳回并给反馈后，模型重新产出新计划。
- 执行中点停止，中断且已改动文件保留。
- 全部步骤完成后 Plan Card 显示全绿，chat:done 触发。

#### 第十三步：模式打磨与集成

**目标：** 两种模式和 v0.1/v0.2 能力无缝集成。

**交付内容：**
1. 模式选择持久化到 Session，切换即时生效。
2. 计划与执行过程的工具调用结果照常进入 Context Receipt / 记忆提取 / 压缩。
3. 计划全文作为一条特殊消息存入 SQLite（便于会话恢复后仍能看到当时的计划）。
4. 错误处理：Planning 阶段模型不调 submit_plan（跑满迭代）时给友好提示引导。

**验收标准：**
- 关闭重开应用，Session 恢复后仍记得模式、工作目录、历史计划卡片。
- 计划模式产生的 tool 调用出现在对应 Context Receipt 中。
- 编码模式行为与 v0.2 完全一致，无回归。

### 18.8 v0.3 验收标准

完成信号：用户打开自己电脑上一个已有的 React 项目文件夹，选择"计划模式"，说"帮我把这个项目的 class 组件重构成函数组件"，Agent 能：

1. Planning 阶段：读关键组件文件、看目录结构，产出一份分步计划（列出要改哪些文件、每个文件怎么改、风险是什么），全程不改任何文件。
2. 用户在 Plan Card 上审阅，删掉其中一个不想动的文件对应的步骤，点"批准执行"。
3. Execution 阶段：Agent 按（被编辑过的）计划逐个文件用 str_replace 重构，每步在 Plan Card 上亮起进度状态。
4. 中途某步报错，Agent 读错误、自行修复后继续。
5. 全部完成，Agent 用文字总结改了哪些文件、如何验证。

在这个过程中：
- 文件树显示的是用户真实项目目录，改动实时反映。
- 所有改动都发生在用户打开的目录内，越界被拒绝。
- 用户随时可停止。
- 计划、工具调用、命令输出全部进入已有的上下文 / 记忆 / 压缩体系。

### 18.9 v0.3 不包含

- 多工作区同时打开（一个 Session 仍只绑一个目录）。
- 计划步骤的并行执行（仍串行）。
- Git 集成（commit / diff 视图 / 分支操作）——虽然 Planning 阶段允许 `git status` 只读，但不做写操作。
- 计划模板 / 计划复用。
- 沙箱隔离执行（仍直接在用户目录操作，靠路径校验 + 危险命令拦截保证安全）。
- 多 Provider、浏览器预览、MCP（延续 v0.2 的边界）。
