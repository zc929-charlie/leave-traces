# 留迹 API 契约 v1

Base path: `/api`。请求和响应均为 UTF-8 JSON，文件上传除外。时间使用 ISO 8601 UTC，ID 使用字符串 UUID/ULID。所有列表默认按 createdAt 倒序，支持 `limit`（默认 20，最大 100）和不透明 `cursor`。

## 通用约定

认证：`Authorization: Bearer <accessToken>`。
错误 envelope：

```json
{"error":{"code":"VALIDATION_ERROR","message":"可展示的中文错误","details":{}}}
```

状态：非法输入 400/422；未认证 401；已认证但无权限或同意关闭 403；不存在或隐藏他人资源 404；版本冲突 409；速率限制 429；供应商/模型未配置 503。

写操作接受 `Idempotency-Key`。同一用户 + 同 key + 同请求返回第一次结果；同 key 不同请求返回 409。实体更新要求 `version`，不一致返回 409 和当前 version。

CORS 允许以下来源，不支持 `*`：
- https://cvswkma7sfcn4.ok.kimi.link
- http://localhost:3000
- http://127.0.0.1:3000
- http://localhost:7100

允许方法：GET、POST、PUT、DELETE、OPTIONS。允许头：Authorization、Content-Type、Idempotency-Key。避免 PATCH，所有更新使用 PUT。

## 健康与能力

### GET /api/health（公开）

200：
```json
{"ok":true,"database":"up","capabilities":{"face":true,"emotion":true,"ai":false,"push":true,"payment":false},"version":"server-version"}
```
capability 表示真实依赖已配置且可用，不代表演示开关。

## 账号、资料与授权

### POST /api/auth/register（公开，限流）

Request：
```json
{"phone":"13800000000","password":"至少8位且含字母数字","displayName":"林同学"}
```
201：`AuthResponse`。重复手机号 409。

### POST /api/auth/login（公开，限流）

Request：`{phone,password}`；200：`AuthResponse`；错误凭据统一 401 INVALID_CREDENTIALS。

`AuthResponse`：
```json
{"accessToken":"...","refreshToken":"...","expiresIn":7200,"user":{"id":"u1","phone":"13800000000","displayName":"林同学","major":"软件工程 · 2025 级","bio":"","role":"member","classId":null}}
```

### POST /api/auth/refresh（公开但需有效 refreshToken）
Request `{refreshToken}`；200 `AuthResponse`；旧 refresh token 立即撤销。

### POST /api/auth/logout（认证）
Request `{refreshToken}`；204，撤销该 token 系列。

### GET /api/auth/me（认证）
200：当前 user。

### PUT /api/me/profile（认证）
Request `{displayName,major,bio,version}`，长度分别最大 40/100/300；200 更新后的 user。

### GET /api/me/settings（认证）
200：
```json
{"faceConsent":false,"blurOthers":true,"emotionConsent":false,"togetherConsent":true,"retentionDays":null,"push":{"onThisDay":true,"weekly":true,"blindBox":false,"dailyTime":"20:00","timezone":"Asia/Shanghai"},"version":1}
```

### PUT /api/me/settings（认证）
Request 为完整 settings + version；200 新 settings。撤回 faceConsent 后禁止新匹配；`DELETE /api/face/enrollment` 才真正删除模板。

## 媒体、记忆与目标

### POST /api/media（认证，multipart/form-data）

字段 `file`：JPEG/PNG/WebP，最大 10 MB；可选 `purpose=memory|face_enrollment`。
201：`{"media":{"id":"m1","url":"/api/media/m1/content","mimeType":"image/jpeg","width":1200,"height":900,"size":12345}}`。
`GET /api/media/{id}/content` 必须认证并验证媒体所属或 approved 班级权限；不能公开永久 URL。

### GET /api/memories（认证）
可选 `query,tag,from,to,limit,cursor`。200 `{items:Memory[],nextCursor:null}`。

Memory：
```json
{"id":"mem1","mediaId":"m1","src":"/api/media/m1/content","capturedAt":"2026-12-10T12:00:00Z","title":"项目第一版","note":"...","location":"创新实验室","mood":"充实","tag":"项目实践","emotionAnalysis":null,"version":1,"createdAt":"...","updatedAt":"..."}
```

### POST /api/memories（认证）
Request：必填 `mediaId,capturedAt,title`，可选 `note,location,mood,tag`；mediaId 必须属于当前用户且未绑定其他记忆。201 Memory。

### GET /api/memories/{id}（认证，owner）
200 Memory。

### PUT /api/memories/{id}（认证，owner）
Request：完整可变字段 + version；200 Memory。

### DELETE /api/memories/{id}（认证，owner）
204；媒体是否删除遵循引用计数，不影响其他记录。

### GET /api/goals（认证）
200 `{items:Goal[]}`。Goal：`{id,title,category,deadline,progress,next,color,version,createdAt,updatedAt}`。

### POST /api/goals（认证）
Request `{title,category,deadline,progress,next,color}`；progress 0..100。201 Goal。

### PUT /api/goals/{id}（认证，owner）
完整可变字段 + version；200 Goal。

### DELETE /api/goals/{id}（认证，owner）
204。

## 人脸与表情分析

### POST /api/face/enrollment（认证，faceConsent=true）
Request `{mediaId}`。照片必须恰好一张清晰人脸。真实检测并向量化，加密存储本人模板；重复 enrollment 可替换并要求 version 或显式 replace=true。
201：`{"enrolled":true,"faceCount":1,"modelVersion":"actual-model","updatedAt":"..."}`。多脸/无脸 422。

### DELETE /api/face/enrollment（认证）
204，永久删除当前用户模板和关联中间特征。

### POST /api/face/match（认证，faceConsent=true）
Request `{mediaId}`。仅与当前用户已授权模板比较，用于本人影像归档。
200：`{"matched":true,"score":0.91,"threshold":0.75,"modelVersion":"actual-model","analyzedAt":"..."}`。无模板 409 FACE_NOT_ENROLLED。不能返回他人身份或模板。

### POST /api/analysis/emotion（认证，emotionConsent=true）
Request `{memoryId}` 或 `{mediaId}` 二选一，资源必须属于本人。
200：
```json
{"id":"ea1","mediaId":"m1","label":"happy","scores":{"happy":0.88,"neutral":0.06,"sad":0.01,"surprise":0.02,"angry":0.01,"fearful":0.01,"disgusted":0.01},"modelVersion":"actual-model","analyzedAt":"..."}
```
无脸/多脸 422；模型缺失 503。情绪曲线从已保存真实分析聚合，无数据时返回空数组和 sampleSize=0。

### GET /api/analysis/emotion/weekly?week=2026-W50（认证）
200 `{items:[{day,label,score,sampleSize}],sampleSize,associations:{scenes:[],sleep:[]}}`。没有睡眠数据时不得生成虚假关联。

## 大模型对话

### POST /api/assistant/chat（认证）
Request `{message:"...", "conversationId":null}`；message 1..4000 字。
服务端仅取当前用户授权范围内的近期 memories/goals，调用真实文本模型并持久化对话。
200：
```json
{"conversationId":"c1","message":{"id":"msg1","role":"assistant","content":"...","createdAt":"..."},"provider":"configured-provider","model":"configured-model","contextMemoryIds":["mem1"]}
```
无配置 503；不得回退本地模板答案。

### GET /api/assistant/conversations/{id}（认证，owner）
200 `{id,messages:[{id,role,content,createdAt}]}`。

## 后台推送

### GET /api/push/vapid-public-key（公开）
200 `{publicKey:"..."}`；未配置 503 PUSH_NOT_CONFIGURED。

### POST /api/push/subscriptions（认证）
Request 标准 PushSubscription：`{endpoint,keys:{p256dh,auth}}`；201，按 endpoint 唯一并绑定当前用户。

### DELETE /api/push/subscriptions（认证）
Request `{endpoint}`；204。

### POST /api/internal/push/dispatch（内部）
头 `X-Dispatch-Secret`，Request `{type:"daily"|"weekly"|"on_this_day","scheduledFor":"..."}`。仅内部调度器可调用；202 `{dispatched,expiredRemoved,runId}`，相同 type+scheduledFor+subscription 幂等。

## 增量同步

### GET /api/sync/changes?cursor=...（认证）
200 `{changes:[{cursor,entityType,entityId,operation,version,occurredAt}],nextCursor}`；只含当前用户有权数据。

### POST /api/sync/mutations（认证）
Request `{clientMutationId,entityType:"goal"|"memory"|"settings",operation:"upsert"|"delete",entityId,data,baseVersion}`。
200 `{entity,changeCursor,duplicate:false}`；冲突 409；重复 clientMutationId 返回首次结果。

### GET /api/sync/events（认证，SSE）
`text/event-stream`，事件 `change` 包含 changeCursor/entityType/entityId，定期 heartbeat。前端使用带 Authorization 的 fetch stream，不在 URL 传 token。

## 班级共创

### GET /api/classes/{classId}/submissions（认证，本班成员）
200 `{items:Submission[]}`。Submission：`{id,classId,authorId,authorName,memoryId,title,status:"pending"|"approved"|"rejected",reviewerId,reviewedAt,version,createdAt}`。member 只能看 approved 或本人投稿；class_admin 可看全部。

### POST /api/classes/{classId}/submissions（认证，本班成员且允许投稿）
Request `{memoryId,title}`；201 pending Submission。

### POST /api/classes/{classId}/submissions/{id}/review（认证，class_admin）
Request `{decision:"approved"|"rejected",version}`；200 Submission。

### GET /api/classes/{classId}/permissions（认证，本班成员）
200 `{allowSubmit,allowReview,allowDownload,version}`。

### PUT /api/classes/{classId}/permissions（认证，class_admin）
完整字段 + version；200。

## 订单与支付

价格规则（服务端唯一事实源）：A5_HARD_COVER 基础 6900 分，A5_SOFT_COVER 基础 4900 分；20 页以上每增加 2 页加 300 分；pages 必须为 20..60 的偶数。

### POST /api/orders（认证）
Request `{spec:"A5_HARD_COVER"|"A5_SOFT_COVER","pages":24}`。
201：`{id,spec,pages,amountFen,currency:"CNY",status:"pending_payment",createdAt}`。客户端不能传金额。

### GET /api/orders/{id}（认证，owner）
200 Order + `{paymentStatus:"unpaid"|"processing"|"paid"|"failed","transactionId":null}`。

### POST /api/orders/{id}/payments/wechat-native（认证，owner）
仅 pending_payment 可调。服务端创建真实微信支付 V3 Native 订单。
200 `{orderId,codeUrl,prepayId,amountFen,status:"processing"}`。未配置 503；不得伪造 codeUrl。

### POST /api/payments/wechat/notify（微信支付回调，无用户 Bearer）
验证平台证书签名、时间戳、nonce，使用 API v3 key 解密；校验 appid/mchid/orderId/amount 后幂等标记 paid。按微信规范返回 200 或 4xx/5xx。假签名必须拒绝，不能仅凭请求体改状态。

## 最低验收用例

1. 用户 A 注册、登录、创建目标与记忆，刷新后回读一致；无 token 访问为 401。
2. 用户 B 不能读取/修改 A 的记忆、对话、订单、媒体和生物模板；响应 404 或 403。
3. 重复 Idempotency-Key 不重复创建；旧 version 更新返回 409。
4. 普通 member 审核班级投稿为 403；class_admin 审核后另一账号可读取 approved。
5. 未开启人脸/表情授权分别为 403；无真实模型时 503，不返回模拟结果。
6. 有授权和模型时，同一人照片 match 达到阈值，不同人低于阈值；表情 scores 来自真实推理。
7. AI 未配置为 503；配置后回复含真实 provider/model，且只能使用调用者自己的上下文。
8. Web Push 未订阅时不伪造成功；真实订阅可收到 dispatch 测试消息，失效订阅被清理。
9. 订单金额由服务端计算；未配置支付为 503；伪造回调不能改 paid。不得自动付款。
