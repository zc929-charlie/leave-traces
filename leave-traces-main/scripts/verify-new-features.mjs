// 综合验证：扩展的 10 组后端功能。纯 Node（fetch + crypto + mysql2）。
import { createHmac } from "node:crypto";
import mysql from "mysql2/promise";

const BASE = "http://localhost:3000";
let passed = 0;
function check(name, cond, extra = "") {
  if (!cond) throw new Error(`断言失败: ${name} ${extra}`);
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
  let data = null;
  const text = await res.text();
  if (text) data = JSON.parse(text);
  return { status: res.status, data };
}

const phone = () => `139${String(Date.now()).slice(-8)}`;
const PWD = "test1234abcd";

// ============ Part A：普通成员侧 ============
console.log("【Part A】成员侧功能");
const reg = await api("POST", "/api/auth/register", null, {
  phone: phone(),
  password: PWD,
  displayName: "测试同学",
});
check("注册成功", reg.status === 201);
const token = reg.data.accessToken;
const userId = reg.data.user.id;

// 标签
const tag = await api("POST", "/api/tags", token, { name: "竞赛", color: "#2563eb" });
check("创建标签", tag.status === 201 && tag.data.name === "竞赛");
const tagList = await api("GET", "/api/tags", token);
check("标签列表包含", tagList.data.items.some((t) => t.name === "竞赛"));
const tagUpd = await api("PUT", `/api/tags/${tag.data.id}`, token, { color: "#dc2626" });
check("更新标签颜色", tagUpd.data.color === "#dc2626");
const tagDel = await api("DELETE", `/api/tags/${tag.data.id}`, token);
check("删除标签", tagDel.status === 204);

// 里程碑
const ms = await api("POST", "/api/milestones", token, {
  title: "第一次获奖",
  date: "2026-05-01",
});
check("创建里程碑", ms.status === 201 && ms.data.version === 1);
const msConflict = await api("PUT", `/api/milestones/${ms.data.id}`, token, {
  title: "改名",
  version: 999,
});
check("乐观锁冲突返回 409", msConflict.status === 409);
const msUpd = await api("PUT", `/api/milestones/${ms.data.id}`, token, {
  title: "第一次获奖（改）",
  version: 1,
});
check("正确版本更新成功", msUpd.status === 200 && msUpd.data.version === 2);
const msDel = await api("DELETE", `/api/milestones/${ms.data.id}`, token);
check("删除里程碑", msDel.status === 204);

// 未来信
const deliverAt = new Date(Date.now() + 7 * 86400_000).toISOString();
const letter = await api("POST", "/api/letters", token, {
  content: "希望你坚持下来了。",
  deliverAt,
});
check("创建未来信", letter.status === 201 && letter.data.letterStatus === "waiting");
const letterCancel = await api("POST", `/api/letters/${letter.data.id}/cancel`, token);
check("取消未来信", letterCancel.data.letterStatus === "cancelled");

// 同框授权
const grant = await api("POST", "/api/people/grants", token, { otherName: "室友阿杰" });
check("发起同框授权", grant.status === 201 && grant.data.shareStatus === "pending");
const grantRevoke = await api("POST", `/api/people/grants/${grant.data.id}/revoke`, token);
check("撤销同框授权", grantRevoke.data.shareStatus === "revoked");

// 通知
const unread = await api("GET", "/api/notifications/unread-count", token);
check("未读通知数接口", unread.status === 200 && typeof unread.data.count === "number");
const notifList = await api("GET", "/api/notifications", token);
check("通知列表接口", notifList.status === 200);

// 导出
const exp = await api("POST", "/api/exports", token, { format: "json" });
check("创建并完成 JSON 导出", exp.status === 201 && exp.data.exportStatus === "succeeded");
const dl = await fetch(`${BASE}/api/exports/${exp.data.id}/download`, {
  headers: { Authorization: `Bearer ${token}` },
});
check("导出文件可下载", dl.status === 200);
const bundle = await dl.json();
check("导出内容结构正确", bundle.app === "留迹" && Array.isArray(bundle.memories));
const pdfExp = await api("POST", "/api/exports", token, { format: "pdf" });
check("PDF 导出明确失败不伪造", pdfExp.data.exportStatus === "failed");

// ============ Part B：校方管理员侧 ============
console.log("【Part B】校方管理与设备 HMAC 链路");
const adminReg = await api("POST", "/api/auth/register", null, {
  phone: phone(),
  password: PWD,
  displayName: "校方管理员",
});
const adminId = adminReg.data.user.id;

const conn = await mysql.createConnection({
  host: "127.0.0.1",
  user: "root",
  password: "123456",
  database: "liuji",
  allowPublicKeyRetrieval: true,
});
await conn.execute("UPDATE users SET role='school_admin' WHERE id=?", [adminId]);
await conn.end();

// 重新登录，让 access token 携带新角色
const adminLogin = await api("POST", "/api/auth/login", null, {
  phone: adminReg.data.user.phone,
  password: PWD,
});
const adminToken = adminLogin.data.accessToken;
check("管理员登录", adminLogin.data.user.role === "school_admin");

const memberForbidden = await api("GET", "/api/admin/schools", token);
check("普通成员访问管理端 403", memberForbidden.status === 403);

const school = await api("POST", "/api/admin/schools", adminToken, {
  name: "厦门理工学院",
  code: `S${Date.now() % 100000}`,
});
check("创建学校", school.status === 201);
const schoolId = school.data.id;

const place = await api("POST", `/api/admin/schools/${schoolId}/places`, adminToken, {
  code: "LIB-01",
  name: "图书馆一楼大厅",
  category: "公共空间",
});
check("创建地点", place.status === 201);
const placeId = place.data.id;

const device = await api("POST", `/api/admin/places/${placeId}/devices`, adminToken, {
  name: "大厅采集设备",
  deviceType: "camera",
});
check("注册设备并返回一次性密钥", device.status === 201 && !!device.data.secret);
const deviceId = device.data.device.id;
const secret = device.data.secret;

// 构造 HMAC 签名事件
const nonce = `n-${Date.now()}`;
const timestamp = String(Date.now());
const eventBody = JSON.stringify({ eventType: "capture", mediaId: null });
const canonical = [deviceId, nonce, timestamp, eventBody].join("\n");
const signature = createHmac("sha256", secret).update(canonical).digest("hex");

const ingest = await fetch(`${BASE}/api/device-events`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-device-id": deviceId,
    "x-nonce": nonce,
    "x-timestamp": timestamp,
    "x-signature": signature,
  },
  body: eventBody,
});
check("设备事件签名通过 201", ingest.status === 201);

const replay = await fetch(`${BASE}/api/device-events`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-device-id": deviceId,
    "x-nonce": nonce,
    "x-timestamp": timestamp,
    "x-signature": signature,
  },
  body: eventBody,
});
check("重放同一 nonce 返回 409", replay.status === 409);

const badSig = await fetch(`${BASE}/api/device-events`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-device-id": deviceId,
    "x-nonce": `n-${Date.now()}-bad`,
    "x-timestamp": String(Date.now()),
    "x-signature": "deadbeef",
  },
  body: eventBody,
});
check("错误签名返回 401", badSig.status === 401);

const disable = await api("POST", `/api/admin/devices/${deviceId}/disable`, adminToken);
check("禁用设备", disable.data.status === "disabled");

const audit = await api("GET", "/api/audit-logs?action=school.create", adminToken);
check("审计日志可追溯", audit.status === 200 && audit.data.items.length > 0);

console.log(`\n全部通过：${passed} 项断言`);
