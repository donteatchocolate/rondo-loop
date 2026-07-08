# Rondo Loop

> Every memory has a source.
> Every response has a context receipt.
> Every compression leaves a record.

Rondo Loop 是一个让**记忆、上下文和压缩过程都清晰可见**的桌面编程 Agent。

## 特性

- **可见记忆** — Agent 自动从对话中提取记忆候选，用户确认后成为长期记忆。每次召回都显示来源和匹配原因。
- **上下文回执** — 每次回复附带 Context Receipt，展示本轮发送给模型的全量上下文清单（系统提示、历史消息、记忆、恢复摘要），包含优先级、Token 估算和选择原因。
- **压缩可审计** — 当对话接近上下文窗口限制时自动压缩历史，保留恢复摘要。每次压缩都有完整记录，可随时查看。
- **Agent 编码模式** — 支持文件读写、目录列出、bash 命令执行，带路径安全边界和危险命令拦截。
- **计划模式** — Agent 先产出结构化计划，用户可编辑、批准或驳回后执行。
- **工作区** — 支持托管工作区（Session 私有）和打开外部文件夹，Agent 在指定工作区内操作。
- **Local-first** — 所有数据存储在本地 SQLite，不依赖云端服务。应用重启后会话、记忆和压缩记录完整保留。
- **双 API 格式** — 同时兼容 Anthropic Messages API 和 OpenAI Chat Completions API。

## 快速开始

### 环境要求

- Node.js ≥ 18
- pnpm ≥ 8
- macOS（当前首发平台）

### 安装依赖

```bash
pnpm install
```

### 开发模式

```bash
pnpm dev
```

### 构建发布包

```bash
# Apple Silicon
pnpm build:mac

# Intel
pnpm build:mac:x64
```

### 运行测试

```bash
pnpm test
```

## 配置模型

首次启动后，点击顶部"配置模型"按钮：

1. **选择 API 格式** — Anthropic 或 OpenAI 兼容
2. **填写 API Key** — 你的模型提供商 API Key
3. **填写 Base URL** — API 端点地址
   - Anthropic: `https://api.anthropic.com`
   - OpenAI: `https://api.openai.com/v1`
   - 火山引擎方舟: `https://ark.cn-beijing.volces.com/api/v3`
4. **填写 Model ID** — 模型标识符
5. 点击"测试连接"验证配置

## 项目结构

```
src/
├── main/               # Electron 主进程
│   ├── agent/           # Agent Loop、工具系统
│   │   ├── loop.ts      # Agent 主循环
│   │   ├── tools/       # 文件、bash 工具
│   │   └── process-manager.ts
│   ├── database/        # SQLite + Drizzle ORM
│   ├── ipc/             # IPC 通信处理
│   ├── llm/             # LLM 客户端
│   │   ├── ark.ts       # API 调用（流式/非流式）
│   │   ├── context.ts   # 上下文组装
│   │   ├── memory.ts    # 记忆提取与召回
│   │   ├── compression.ts # 上下文压缩
│   │   └── tokens.ts     # Token 估算
│   ├── workspace/       # 工作区管理
│   └── logger.ts
├── renderer/           # React 渲染进程
│   └── src/
│       ├── components/  # UI 组件
│       └── store/       # Zustand 状态管理
├── preload/             # Electron preload 脚本
└── types/               # 共享类型定义
```

## 技术栈

| 层 | 技术 |
|----|------|
| 框架 | Electron 31 + React 18 |
| 构建 | electron-vite + electron-builder |
| 状态 | Zustand |
| 样式 | Tailwind CSS |
| 数据库 | better-sqlite3 + Drizzle ORM |
| 测试 | Vitest |
| 日志 | Pino |

## 开源协议

[MIT License](./LICENSE)
