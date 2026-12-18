# 留迹 API v1 — 接口文档（与 api-contract.md 一致）

Base path `/api`，UTF-8 JSON。时间 ISO 8601 UTC，ID 为 UUID 字符串。
认证 `Authorization: Bearer <accessToken>`（除标注公开的接口）。
错误 envelope：`{"error":{"code","message","details"}}`。
状态码：400/422 非法输入；401 未认证；403 无权限/未授权；404 不存在或隐藏他人资源；409 版本/幂等冲突；429 限流；503 供应商/模型未配置；502 供应商调用失败。
写操作接受 `Idempotency-Key`：同用户+同 key+同请求返回首次结果；同 key 不同请求 409。更新带 `version`，不一致 409 并返回当前 version。
CORS 精确 allowlist：`https://cvswkma7sfcn4.ok.kimi.link`、`http://localhost:3000`、`http://127.0.0.1:3000`、`http://localhost:7100`；方法 GET/POST/PUT/DELETE/OPTIONS；头 Authorization、Content-Type、Idempotency-Key。

## 健康
- GET `/api/health`（公开）→ `{ok,database,capabilities:{face,emotion,ai,push,payment},version}`；capability=真实依赖已配置，不泄露值。

## 账号与设置
- POST `/api/auth/register`（公开，限流）`{phone,password,displayName}` → 201 AuthResponse；重复手机号 409。密码 bcrypt 哈希存储。
- POST `/api/auth/login`（公开，限流）`{phone,password}` → AuthResponse；错误凭据 401 INVALID_CREDENTIALS。
- POST `/api/auth/refresh` `{refreshToken}` → AuthResponse；旧 token 立即撤销（重放检测：已撤销 token 再次使用撤销全部 token）。
- POST `/api/auth/logout`（认证）`{refreshToken}` → 204。
- GET `/api/auth/me`（认证）→ 当前 user。
- PUT `/api/me/profile` `{displayName,major,bio,version}`（40/100/300 字上限）→ user。
- GET `/api/me/settings` / PUT `/api/me/settings`（完整 settings+version，乐观锁）。

## 媒体、记忆、目标
- POST `/api/media`（multipart/form-data，字段 file；JPEG/PNG/WebP，≤10MB；魔数嗅探校验）→ 201 `{media:{id,url,mimeType,width,height,size}}`。存平台对象存储，库中只存 key。
- GET `/api/media/{id}/content`（认证；本人媒体或本班 approved 投稿引用媒体；他人 → 404）。
- GET/POST `/api/memories`（列表支持 query,tag,from,to,limit,cursor 游标分页）；GET/PUT/DELETE `/api/memories/{id}`（owner，PUT 带 version）。
- GET/POST `/api/goals`；PUT/DELETE `/api/goals/{id}`（owner，PUT 带 version；progress 0..100）。

## 人脸与表情（模型未供给 → 明确 503，绝不返回模拟结果）
- POST `/api/face/enrollment`（faceConsent）`{mediaId}`；无 consent 403 FACE_CONSENT_REQUIRED；无模型 503 FACE_MODEL_UNAVAILABLE。
- DELETE `/api/face/enrollment` → 204 永久删除模板（不依赖模型）。
- POST `/api/face/match`（faceConsent）`{mediaId}`；无模板 409 FACE_NOT_ENROLLED；无模型 503。模板加密（AES-256-GCM，BIOMETRIC_ENCRYPTION_KEY），仅余弦匹配阈值 0.75。
- POST `/api/analysis/emotion`（emotionConsent；memoryId/mediaId 二选一，owner）；无 consent 403 EMOTION_CONSENT_REQUIRED；无模型 503 EMOTION_MODEL_UNAVAILABLE。文案仅“表情线索”，不推断疾病/人格。
- GET `/api/analysis/emotion/weekly?week=2026-W50` → `{items:[{day,label,score,sampleSize}],sampleSize,associations:{scenes:[],sleep:[]}}`；无数据空数组 sampleSize=0，无睡眠数据不生成虚假关联。

## 大模型对话
- POST `/api/assistant/chat` `{message(1..4000),conversationId}`；服务端只取调用者本人近期 memories/goals 作为上下文，真实调用配置的 OpenAI 兼容模型（默认平台 Kimi 网关，model=listModels() 的 defaultModelId）。200 `{conversationId,message,provider,model,contextMemoryIds}`；未配置 503 AI_PROVIDER_UNAVAILABLE；供应商失败 502 AI_PROVIDER_ERROR；不回退模板答案。
- GET `/api/assistant/conversations/{id}`（owner）。

## 推送
- GET `/api/push/vapid-public-key`（公开）；未配置 503 PUSH_NOT_CONFIGURED。
- POST/DELETE `/api/push/subscriptions`（认证；按 endpoint 唯一绑定当前用户）。
- POST `/api/internal/push/dispatch`（内部；`X-Dispatch-Secret`）`{type:"daily"|"weekly"|"on_this_day",scheduledFor}` → 202 `{dispatched,expiredRemoved,runId}`；按 (type,scheduledFor) 幂等重放；失效订阅（404/410）自动清理。
  调度器配置：由平台定时任务/外部 cron 按用户 push 偏好（dailyTime、timezone）周期调用本接口，密钥只在服务端与调度器间共享。

## 增量同步
- GET `/api/sync/changes?cursor=` → `{changes:[{cursor,entityType,entityId,operation,version,occurredAt}],nextCursor}`；只含当前用户（及本班）数据。
- POST `/api/sync/mutations` `{clientMutationId,entityType:"goal"|"memory"|"settings",operation:"upsert"|"delete",entityId,data,baseVersion}` → `{entity,changeCursor,duplicate:false}`；重复 clientMutationId 返回首次结果 duplicate:true；baseVersion 冲突 409。
- GET `/api/sync/events`（SSE）`text/event-stream`，`change` 事件含 changeCursor/entityType/entityId，定期 heartbeat；带 Authorization fetch stream，不在 URL 传 token。

## 班级共创
- GET/POST `/api/classes/{classId}/submissions`（本班成员；投稿默认 pending；member 只见 approved 或本人，class_admin 见全部；非本班 404）。
- POST `/api/classes/{classId}/submissions/{id}/review`（仅 class_admin）`{decision,version}`；member 403；重复审核 409 ALREADY_REVIEWED。
- GET/PUT `/api/classes/{classId}/permissions`（读：本班成员；写：仅 class_admin，带 version）。
- 班级创建与角色指派为服务端管理动作（`db/seed.ts`），契约未定义班级创建接口。

## 订单与支付
- 价格（服务端唯一事实源）：A5_HARD_COVER 6900 分 / A5_SOFT_COVER 4900 分；20 页以上每 +2 页 +300 分；pages 20..60 偶数。
- POST `/api/orders` `{spec,pages}` → 201 `{id,spec,pages,amountFen,currency:"CNY",status:"pending_payment",createdAt}`；客户端不传金额。
- GET `/api/orders/{id}`（owner）→ Order + `{paymentStatus,transactionId}`；配置后同步查询微信侧状态并幂等更新。
- POST `/api/orders/{id}/payments/wechat-native`（owner，仅 pending_payment）→ 微信 V3 Native 真实下单 `{orderId,codeUrl,prepayId,amountFen,status:"processing"}`；未配置 503 PAYMENT_NOT_CONFIGURED，不伪造 codeUrl。
- POST `/api/payments/wechat/notify`（无用户 Bearer）：校验平台证书签名/时间戳/nonce，APIv3 key 解密，校验 appid/mchid/out_trade_no/amount 后幂等标记 paid；假签名 401，不得仅凭请求体改状态。
