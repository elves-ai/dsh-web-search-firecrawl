# dsh-web-search-firecrawl

[English](README.md) | 中文

由 [Firecrawl](https://firecrawl.dev) 支持的搜索提供方，用于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 web 能力 seam（`ctx.web`）：让内置的 `web_search` 工具走 Firecrawl 搜索 API，而不是随产品附带的 DeepSeek 路由。

本插件是一个 Cordis 函数插件，向 seam 注册 `WebSearchProvider`（`id: firecrawl`）——它不拥有 `ctx.web`，也不注册面向模型的工具（工具 schema 仍属于 `@deepseek-ai/dsh-tool-web`）。它调用 Firecrawl 的 `POST /v2/search` 端点，把 `data.web[]` 中的网页结果映射为 seam 规范化的 `WebSearchResult`。

API 密钥在 **DSH「插件 → Firecrawl 插件详情」**中配置，不再占用独立的设置导航项；浅色和深色主题均跟随 Harness 的语义色变量。保留 `$FIRECRAWL_API_KEY` 作为兼容性回退。

## 环境要求

- 插件 `1.2.1` 面向 DSH `^0.3.0-rc.1`。需要 Node.js `^24.22.3 || >=26.13.1`、Cordis `4.2.x` 和宿主提供的 React 19。开发依赖锁定 `rc.4`，同一 profile 不要混装不同版本的 DSH 包。
- `1.2.1` 改用 Firecrawl Search v2，原有 API 密钥和基址无需修改。自托管服务或代理需支持 `POST /v2/search`。
- 从 `1.1.0` 升级时先升级 DSH，保留 `web-search-firecrawl` 行和原有配置，无需重新填写密钥。仍使用 DSH `0.2.1-rc.5` 时请留在插件 `1.1.0`，参见[旧版指南](docs/upgrading-0.2.md)。
- Firecrawl API 密钥。可在 [firecrawl.dev](https://firecrawl.dev) 获取。

## 安装

**在 DSH 插件管理器中选择 npm 来源**，填写 `@elves-ai/dsh-web-search-firecrawl@latest`，不要填写 GitHub 仓库地址。也可使用 [Releases](https://github.com/elves-ai/dsh-web-search-firecrawl/releases/latest) 中的 `elves-ai-dsh-web-search-firecrawl-<版本>.tgz`，下载同页的 `SHA256SUMS` 后运行 `sha256sum -c SHA256SUMS` 校验。

如果启用时报 `Cannot find module .../lib/index.js`，请检查安装来源。`github:elves-ai/dsh-web-search-firecrawl` 和 GitHub 自动生成的 Source code 不包含编译入口。请在插件管理器中移除源码版，再从 npm 安装；仅重新启用无法补齐缺失的文件。手动从源码开发请先按下方开发步骤构建。

使用命令行安装时，以下方式**二选一**：

**方式一：全局安装的 `dsh` CLI**

```sh
dsh plugin --profile web add @elves-ai/dsh-web-search-firecrawl@latest
```

**方式二：`deepseek-harness` 源码检出**（那里的 `dsh` 是 pnpm workspace 脚本，而非全局命令；请在 workspace 根目录下运行）

```sh
pnpm dsh plugin --profile web add @elves-ai/dsh-web-search-firecrawl@latest
```

`dsh plugin` 会在 profile 目录内转发给 pnpm，并自动追加 bundle。该补丁插入 `web-search-firecrawl` 行，将 `web` 的自动选择改为 `searchProvider: firecrawl`，同时保留基础组合的 `fetchProvider: http`。如需其他抓取服务，请在后续 profile 覆盖中同时指定两项。

安装后**重启 `dsh web`**，然后硬刷新页面（Cmd/Ctrl+Shift+R）加载浏览器半的设置页：

```sh
dsh web
```

验证：打开 **插件 → Firecrawl 插件详情** 配置密钥，确认内置的 `tool-web` 已启用、当前会话允许 `web_search`，再让 agent 搜索。缺少密钥时，`searchReady()` 返回 `false`，DSH 可对该次模型请求隐藏 `web_search`；直接调用会报 `WEB_PROVIDER_CREDENTIAL_MISSING`，不会发送请求或自动改用其他服务。

若想让 DSH 自行选择，可在「网页搜索与获取」中选择「自动选择」，或在 profile 的 `cordis.patch.yml` 中将 `web` 行改为 `config: { fetchProvider: http }`。只有未设置 `searchProvider` 时，`$DSH_WEB_SEARCH_PROVIDER` 才生效。插件详情开关仅在选中 `firecrawl` 时起作用。

## 更新插件

全局安装的 `dsh` CLI：

```sh
dsh plugin --profile web update --latest @elves-ai/dsh-web-search-firecrawl
```

`deepseek-harness` 源码检出（请在 workspace 根目录下运行）：

```sh
pnpm dsh plugin --profile web update --latest @elves-ai/dsh-web-search-firecrawl
```

`dsh plugin update` 会在 profile 目录内转发给 pnpm；`--latest` 表示升级到 npm 上的最新版本，不受当前已安装版本范围限制。更新后请**重启 `dsh web`**，并硬刷新页面（Cmd/Ctrl+Shift+R）。如果插件安装在其他 profile 中，请把 `web` 替换为对应的 profile 名。

## 卸载

全局安装的 `dsh` CLI：

```sh
dsh plugin --profile web remove @elves-ai/dsh-web-search-firecrawl
```

`deepseek-harness` 源码检出（请在 workspace 根目录下运行）：

```sh
pnpm dsh plugin --profile web remove @elves-ai/dsh-web-search-firecrawl
```

`dsh plugin remove` 会在 profile 目录内转发给 pnpm，并自动把包从 `dsh.profile.bundles` 移除。移除后若无其他覆盖，搜索恢复为 DSH 的自动选择。若曾在 profile 中显式指定 `firecrawl`，卸载前请先改回自动选择。通过 CLI 卸载后重启 `dsh web`。

该命令只移除包与挂载，不会删除设置页已保存的值；若希望一并删除已保存的 API Key，请先在 **Firecrawl** 页面点击「清除」。如果插件安装在其他 profile 中，请把 `web` 替换为对应的 profile 名。

## 切换搜索提供方

安装本插件后，`web` seam 的 `searchProvider` 会切到 `firecrawl`，因此默认会替换原版网页搜索。打开 **插件 → Firecrawl 插件详情** 后，页面顶部的「**使用 Firecrawl**」开关可以在两者之间实时切换：

- **开（默认）**：使用 Firecrawl `POST /v2/search`。
- **关**：`deepseek-official` 和 `deepseek-account` 模型路由使用 `web-search-deepseek` 的 Messages 搜索，按模型 token 计费并写入 `web/deepseek-search-llm-request` 日志。其他路由及未指定路由的请求使用 `web-deepseek-api` 的 Search API，按次计费，遵循其 `searchBilling` 和 `sendOriginalQuestion` 设置（默认可附带用户原始问题）。

回退复用 Cordis Loader 加载的对应官方模块、实时配置及 `deepseekAuth` 服务。自定义组合若未挂载相应提供方，回退不可用，不会改走另一条计费线路。开关立即生效；关闭时保留 Firecrawl 的密钥和参数。

## 配置 API 密钥

打开 **插件 → Firecrawl 插件详情**：

1. 在 **API Key** 输入框粘贴 `fc-...`，点击保存。输入框旁的眼睛按钮可在当前输入过程中切换明文显示/隐藏。
2. 密钥以 `role('secret')` 写入 profile 的 `cordis.patch.yml`：任何接口响应都不会回显已保存的字面值，页面只显示「已配置 / 未配置」。
3. **留空保存表示保持当前密钥**；点击「清除」会移除用户覆盖、恢复组合层值；组合层或环境变量仍有密钥时仍可搜索。
4. 保存后**立即生效**：Loader 更新 `Volatile` 引用，已注册的 provider 会在下一次搜索使用新配置，无需重启。

如果没有在设置页填写密钥，插件仍按兼容方式回退到 `$FIRECRAWL_API_KEY`：

```sh
export FIRECRAWL_API_KEY=fc-...
dsh --profile web
```

## 配置

| 配置键 | 默认值 | 含义 |
|---|---|---|
| `useFirecrawl` | `true` | 是否使用 Firecrawl；`false` 时切换到原版 DeepSeek 网页搜索。 |
| `apiKey` | （空）→ `$FIRECRAWL_API_KEY` | Firecrawl API 密钥。设置页写入的 secret 不回显；为空时回退环境变量。两者都缺失时提供方不可用。 |
| `baseURL` | `https://api.firecrawl.dev` | 端点基址；追加 `/v2/search`。无法解析时提供方不可用。 |
| `limit` | （未设置） | 请求不含 `maxResults` 时使用的默认结果数。留空时不发送默认值。必须是正整数。 |
| `maxSnippetChars` | `600` | 将单个 `description` 映射为 `snippet` 时保留的字符上限。必须是正整数。 |

所有字段均通过 Harness 的标准、已认证 settings Remote API 修改，不再注册独立的 `/firecrawl/api` HTTP 接口。插件的 `Config` schema 自动投影为设置表单；每个字段声明为 `.volatile()`，保存时不重挂载 provider。bundle 配置是继承层，profile 的 `cordis.patch.yml` 是覆盖层：

```yaml
# profile cordis.patch.yml（可选，通常无需配置）
- id: web-search-firecrawl
  name: '@elves-ai/dsh-web-search-firecrawl'
  config:
    limit: 10
```

## 映射

Firecrawl 在 `data.web[]` 中返回网页结果，不返回生成答案，因此省略 `content`。每项条目映射为 `WebSearchSource`：`url` ← `url`、`title` ← `title`、`snippet` ← 修剪并按 `maxSnippetChars` 限长的 `description`（没有非空 description 的条目仍保留可引用的仅 URL 来源）。请求的 `maxResults` 优先于已配置的默认 `limit`，并作为 Firecrawl `limit` 发送，以优化成本和延迟；最终上限由 seam 强制执行。提供方失败（HTTP 错误、网络失败、响应体无法解析或结构不符、`success: false` 信封）以 `WebError` `WEB_PROVIDER_ERROR` 呈现；中止请求以 `WEB_ABORTED` 呈现。HTTP 重定向会在访问 `Location` 指向的目标之前被拒绝。

## 模型体验

通过 `@deepseek-ai/dsh-tool-web` 间接影响：模型看到经 `maxResults` 限制的 URL、标题与限长后的描述，以及消费方错误包装层内的 `Firecrawl search aborted`、`Firecrawl search request failed: <error>` 和 `Firecrawl returned an unprocessable response body: <error>`。生成答案与提供方私有字段不进入上下文。

## 已知限制

- **snippet 是 Firecrawl 的 `description` 摘录，而非搜索引擎摘要**：可能是较长的页面 markdown，因此提供方将其限制为 `maxSnippetChars`；没有 description 的条目完全不带 snippet（仅 URL）。
- **只公开 `limit`／`maxSnippetChars`**：Firecrawl 的其他控制项（语言、国家／地区、时效、位置、定向、抓取选项）等待 `@deepseek-ai/dsh-web` 中提供方无关的 Service Definition 字段。
- **按错误形状分类中止**：只有 `DOMException` 且名为 `AbortError` 时才映射为 `WEB_ABORTED`；携带自定义原因的中止会呈现为 `WEB_PROVIDER_ERROR`。

## 开发

```sh
pnpm install
pnpm run typecheck
pnpm test                            # 单元测试（不联网）
FIRECRAWL_API_KEY=... pnpm run test:e2e  # 真实 API 冒烟，无密钥时自动跳过
pnpm run build                       # 产出 lib/（ESM host）+ lib/client.js（浏览器半）+ lib/types/（d.ts）
pnpm run test:built                  # 验证构建后的 Host 入口和浏览器模块工厂
```

## 许可证

MIT
