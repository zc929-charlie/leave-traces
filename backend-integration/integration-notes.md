# 留迹后端接入记录

- 创建日期：2026-12-10
- 后端开发 chat_id：`1a260415-1ce2-889d-8000-092b39160315`
- 前端来源：`https://cvswkma7sfcn4.ok.kimi.link/`
- 接口契约：`backend-integration/api-contract.md`
- 建设要求：`backend-integration/backend-requirements.md`
- 当前阶段：后端源码已完成并取回；尚未公开发布后端，尚未接入前端。
- 可发布版本：`1a2605c9-4a52-8fc9-8000-0000e7a463a3`，hash `a8c242759836`。
- 源码附件：`backend-integration/liuji-backend-source.zip`，80 个文件，SHA-256 `e42f0e8d2792529235643ecc817fa25b7ca02dd285e6a27810b28a1d1f8c715b`。
- 远端验收：报告 36/36 测试通过，覆盖真实 MySQL、对象存储、鉴权、同步、共创和 AI 网关；本地未复跑服务端测试。
- 可用与受限能力：AI 网关已在远端实测；人脸/表情模型未供给；推送缺 VAPID；支付缺微信商户资料。
- 发布限制：独立跨域 API 后端需要用户明确同意 `public` 后才能发布；公开后仍需保持业务接口鉴权。
- 外部依赖：AI 密钥、VAPID 密钥、微信支付商户资料需通过服务端配置提供；未配置能力不得声称真实可用。
