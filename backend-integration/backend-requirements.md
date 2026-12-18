# 留迹真实后端建设要求

## 目标与边界

为现有本地 React + TypeScript + Vite 网页「留迹」建设独立 HTTP API 后端。不要重建或改写前端 UI。后端必须实现真实服务端逻辑、持久化存储、认证和逐条数据授权；不能用 mock、随机结果、内存 Map 或浏览器 localStorage 代替。

客户端类型：跨域浏览器 H5。
现有前端生产来源：https://cvswkma7sfcn4.ok.kimi.link
本地开发来源：http://localhost:3000、http://127.0.0.1:3000、http://localhost:7100。

这是多用户校园成长档案。影像、embedding、情绪分析、对话、目标和订单均为私有数据。公开发布只开放 API 入口，不代表任何业务数据可匿名访问。除健康检查和 VAPID 公钥外，业务接口默认需要认证。

## 必须实现的能力

1. 真实账号：手机号 + 密码注册/登录，不依赖短信供应商。密码使用 Argon2id 或 bcrypt 哈希。Bearer access token + 可轮换 refresh token，refresh token 只存哈希。支持登出和令牌撤销。角色：member、class_admin。
2. 持久化档案：用户资料、隐私授权、照片元数据、目标、随记、里程碑、对话、共创、订单保存到平台支持的持久化数据库。媒体保存到持久化对象存储或受控文件存储，私有读取需授权。所有记录带 id、ownerId、createdAt、updatedAt、version。
3. 人脸影像归档：用户明确授权后，本人 enrollment 照片经真实人脸检测生成 embedding；只存加密 embedding，不通过 API 返回。归档时进行真实向量匹配并达到阈值才归属本人。支持删除生物模板。禁止伪造相似度。若运行环境无真实模型，返回 503 FACE_MODEL_UNAVAILABLE 并明确报告，不能退回随机/固定结果。
4. 表情线索分析：对本人有权读取的影像做真实模型推理，返回表情标签、各项置信度、模型版本、分析时间。保存结果供情绪曲线使用。文案仅称“表情线索”，不得推断心理疾病或人格。未授权返回 403 EMOTION_CONSENT_REQUIRED。模型不可用返回 503，不得模拟。
5. 大模型回复：服务端读取当前用户自己的记忆和目标作为上下文，调用服务端配置的 OpenAI 兼容文本模型。密钥只在服务端环境变量中。返回答案、conversationId、实际 provider/model、引用的 memoryIds。无密钥或供应商失败返回 503 AI_PROVIDER_UNAVAILABLE/502 AI_PROVIDER_ERROR，不能回退为规则回答。
6. 后台推送：Web Push + VAPID。保存浏览器 subscription，按用户偏好和定时任务发送“那年今日、每周回顾、时光盲盒”。提供受内部密钥保护的 dispatch 接口供调度器调用，并说明平台定时触发配置。重复任务必须幂等，失效订阅自动清理。VAPID 私钥只在服务端。
7. 多人同步：数据库为共享事实源。提供增量 changes、幂等 mutation、乐观锁和 SSE 事件。用户只能同步自己的档案；班级共创按 classId 和角色授权。不同浏览器/账号的数据变化刷新后仍存在。
8. 班级共创：投稿默认 pending；仅 class_admin 可 approve/reject 和修改权限。提交者能读自己的投稿，班级成员只能读 approved 或自己的记录。支持多人通过共享数据库看到相同状态。
9. 纪念册订单和微信支付：订单价格由服务端按规格与页数计算，客户端金额不可信。接入微信支付 V3 Native 下单、支付状态查询、回调验签、解密和幂等更新。未配置商户资料时返回 503 PAYMENT_NOT_CONFIGURED；不得把演示订单标为 paid。不得自动发起真实扣款。
10. 安全：精确 CORS  allowlist（含 OPTIONS）、Authorization/Content-Type/Idempotency-Key 头、JSON body 和上传大小限制、登录与敏感接口速率限制、参数校验、所有 owner/class 查询带权限条件、安全日志不记录 token/密码/照片内容/embedding/密钥。

## 服务端配置名称（只列名称，不在聊天中提供值）

- DATABASE_URL 或平台持久化数据库等价配置
- TOKEN_SECRET
- BIOMETRIC_ENCRYPTION_KEY
- AI_API_KEY、AI_BASE_URL、AI_TEXT_MODEL
- VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY、VAPID_SUBJECT
- PUSH_DISPATCH_SECRET
- WECHAT_PAY_APPID、WECHAT_PAY_MCHID、WECHAT_PAY_PRIVATE_KEY、WECHAT_PAY_SERIAL_NO、WECHAT_PAY_APIV3_KEY、WECHAT_PAY_NOTIFY_URL
- MEDIA_STORAGE 相关平台配置

配置缺失时 /api/health 只报告 capability configured true/false，不泄露值。请说明平台实际支持的密钥配置方式。若平台没有某种持久化或模型能力，明确报告 blocker，不能声称完成。

## 工程与交付要求

- 选择部署环境真实支持的栈；优先 Node.js + TypeScript，并附依赖、启动、迁移和测试命令。
- 提供 OpenAPI 或等价接口文档、数据库 schema/migrations、环境变量示例（无真实值）。
- 保存可发布 website version，返回 version ID，不要自行声称已经公开部署。
- 自动测试至少覆盖：注册登录、未认证 401、越权 403/404、创建并回读记忆、重复 mutation 幂等、版本冲突 409、共创审核权限、非法输入 422、未配置 AI/支付时明确 503、支付假签名拒绝。
- 对可用模型执行真实人脸/表情推理测试；不可用则记录为未验收能力。
- 返回实际 API 路径、配置项、测试证据、version ID 和仍未支持的项目。
