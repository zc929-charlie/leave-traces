# 留迹 AI 代理（Cloudflare Workers · 免费）

一个不到 200 行的无状态代理，把前端的 AI 请求转发到智谱 BigModel 免费模型。

**为什么需要它**：智谱的 `Authorization` 请求属于跨域复杂请求，浏览器预检（OPTIONS）拿不到 CORS 头，前端直连必挂；而且 Key 放前端等于公开发布。Worker 同时解决这两个问题——加 CORS 头、把 Key 藏在服务端环境变量里。

**成本**：Cloudflare Workers 免费层每天 10 万次请求，智谱 Flash 系列模型永久免费。学生 Demo 用不完。

## 快速部署

```bash
cd worker
npm install

# 1) 登录 Cloudflare（会打开浏览器授权，免费账号即可）
npx wrangler login

# 2) 设置密钥：把 sk- 开头的智谱 Key 粘进去（输入时不显示，正常现象）
npx wrangler secret put BIGMODEL_API_KEY

# 3) 部署，终端会输出形如 https://liuji-ai.<你的子域>.workers.dev 的地址
npx wrangler deploy
```

把上一步输出的地址填到前端 `public/ai-config.json` 的 `proxyUrl` 字段即可（或在页面「我的 → AI 服务设置」里临时覆盖）。

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `BIGMODEL_API_KEY` | 是 | 智谱开放平台创建的通用 API Key（`sk-` 开头）。用 `wrangler secret put` 设置，**不要写进 wrangler.toml** |
| `ALLOWED_ORIGIN` | 否 | 允许的页面来源，完整 origin。留空允许任意来源 |
| `TEXT_MODEL` | 否 | 文本模型，默认 `glm-4.7-flash`（200K 上下文，永久免费） |
| `IMAGE_MODEL` | 否 | 图像模型，默认 `cogview-3-flash`（免费） |
| `ENABLE_THINKING` | 否 | `true` 开启深度思考（更慢）；默认关闭，响应更快 |

可选变量同样用 `wrangler secret put <名称>` 设置，或取消 `wrangler.toml` 里对应 `[vars]` 的注释后明文填写（仅限非敏感值）。

## 接口

- `GET /health` — 返回 `{ configured, textModel, imageModel }`，**不返回 Key**。前端用它判断 AI 是否可用。
- `POST /api/chat` — body：`{ messages: [{role, content}], system?: string }`，返回 `{ reply, model, provider }`。
- `POST /api/image` — body：`{ prompt: string, size?: string }`，返回 `{ url, model, provider }`。

未配置 Key 时，接口明确返回 `503 AI_NOT_CONFIGURED`，前端会显示「未配置」，**不会**退回规则回复冒充 AI。
