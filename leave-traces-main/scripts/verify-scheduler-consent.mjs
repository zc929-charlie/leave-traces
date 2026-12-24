// 验证：分项授权落库 + 调度 tick（未来信投递、候选过期）。
import fs from "node:fs";
import mysql from "mysql2/promise";

const BASE = "http://localhost:3000";
let passed = 0;
function check(name, cond) {
  if (!cond) throw new Error(`断言失败: ${name}`);
  passed += 1;
  console.log(`  ✓ ${name}`);
}
async function api(method, path, token, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

// 读取内部密钥
const envText = fs.readFileSync(new URL("../.env", import.meta.url), "utf8");
const internalKey = /^TOKEN_SECRET=(.+)$/m.exec(envText)[1].trim();

const phone = () => `138${String(Date.now()).slice(-8)}`;
const reg = await api("POST", "/api/auth/register", null, {
  phone: phone(),
  password: "test1234abcd",
  displayName: "调度测试",
});
const token = reg.data.accessToken;
const userId = reg.data.user.id;

const settingsBody = (version) => ({
  faceConsent: true,
  blurOthers: true,
  emotionConsent: true,
  togetherConsent: false,
  retentionDays: null,
  push: {
    onThisDay: true,
    weekly: false,
    blindBox: false,
    dailyTime: "20:00",
    timezone: "Asia/Shanghai",
  },
  version,
});

const upd = await api("PUT", "/api/me/settings", token, settingsBody(1));
check("首次更新设置成功", upd.status === 200);

const consents = await api("GET", "/api/me/consents", token);
const byScope = Object.fromEntries(consents.data.items.map((i) => [i.scope, i]));
check("生成四条授权记录", consents.data.items.length === 4);
check("face 授权已开启", byScope.face.granted === true);
check("together 授权关闭", byScope.together.granted === false);
const faceVersion1 = byScope.face.version;

// 再次更新，关闭 face，验证 version 自增
const upd2 = await api("PUT", "/api/me/settings", token, {
  ...settingsBody(2),
  faceConsent: false,
});
check("第二次更新设置成功", upd2.status === 200);
const consents2 = await api("GET", "/api/me/consents", token);
const face2 = consents2.data.items.find((i) => i.scope === "face");
check("face 授权版本自增", face2.granted === false && face2.version === faceVersion1 + 1);

// 直接构造已到期的未来信与候选
const conn = await mysql.createConnection({
  host: "127.0.0.1",
  user: "root",
  password: "123456",
  database: "liuji",
  allowPublicKeyRetrieval: true,
});
// Drizzle 应用以 planetscale/UTC 为基准，测试数据也必须按 UTC 字符串写入
const toUtcSql = (d) => d.toISOString().slice(0, 19).replace("T", " ");
const pastUtc = toUtcSql(new Date(Date.now() - 3600_000));
await conn.execute(
  "INSERT INTO future_letters (id,user_id,content,deliver_at,letter_status,created_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())",
  [crypto.randomUUID(), userId, "这是一封早就该到的信", pastUtc, "waiting"],
);
await conn.execute(
  "INSERT INTO match_candidates (id,user_id,place_id,device_id,media_id,match_status,expires_at,created_at,updated_at) VALUES (?,?,NULL,NULL,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())",
  [crypto.randomUUID(), userId, crypto.randomUUID(), "pending", pastUtc],
);
await conn.end();

// 错误内部密钥 → 401
const badTick = await fetch(`${BASE}/api/internal/scheduler/tick`, {
  method: "POST",
  headers: { "x-internal-key": "wrong" },
});
check("错误内部密钥拒绝", badTick.status === 401);

// 正确密钥触发 tick
const tickRes = await fetch(`${BASE}/api/internal/scheduler/tick`, {
  method: "POST",
  headers: { "x-internal-key": internalKey },
});
const tick = await tickRes.json();
check("tick 执行成功", tickRes.status === 200);
check("到期未来信已投递", tick.deliveredLetters >= 1);
check("过期候选已处理", tick.expiredCandidates >= 1);

// 验证未来信送达通知存在
const notifs = await api("GET", "/api/notifications", token);
check("产生未来信送达通知", notifs.data.items.some((n) => n.type === "letter_delivered"));

console.log(`\n全部通过：${passed} 项断言`);
