/**
 * 账号删除端到端验证：
 * 影响清单、错误密码拒绝、正确密码删除、数据与存储文件清理、旧令牌失效、审计保留。
 * 运行：node scripts/verify-account-deletion.mjs
 */
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const BASE = "http://localhost:3000";
const API = BASE + "/api";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const storageRoot = path.join(root, ".local-data/storage");

let pass = 0;
function check(name, cond, extra = "") {
  if (!cond) {
    console.error(`FAIL: ${name} ${extra}`);
    process.exitCode = 1;
  } else {
    pass += 1;
    console.log(`PASS ${name}`);
  }
}

async function jf(p, { token, method = "GET", body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(API + p, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { status: res.status, data };
}

// 1. 注册
const phone = "138" + String(Date.now()).slice(-8);
const PWD = "test1234abcd";
let r = await jf("/auth/register", {
  method: "POST",
  body: { phone, password: PWD, displayName: "删除测试" },
});
check("注册成功", r.status === 201, r.status);
const token = r.data.accessToken;
const userId = r.data.user.id;

// 2. 上传图片并确认文件落盘
const imgBytes = await readFile(path.join(root, "public/images/project.jpg"));
const form = new FormData();
form.append("file", new Blob([imgBytes], { type: "image/jpeg" }), "p.jpg");
form.append("purpose", "memory");
const upRes = await fetch(API + "/media", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
  body: form,
});
const up = await upRes.json();
const mediaId = up.media.id;
const filePath = path.join(storageRoot, `media/${userId}/${mediaId}.jpg`);
await access(filePath);
check("上传图片已落盘", !!mediaId);

// 3. 创建记忆、目标、标签、里程碑
r = await jf("/memories", {
  token,
  method: "POST",
  body: { mediaId, capturedAt: new Date().toISOString(), title: "一条记忆", note: "x", mood: "开心", tag: "标签" },
});
check("创建记忆", r.status === 201, r.status);
r = await jf("/goals", {
  token,
  method: "POST",
  body: { title: "一个目标", category: "成长", progress: 10, color: "#123456" },
});
check("创建目标", r.status === 200 || r.status === 201, r.status);
r = await jf("/tags", {
  token,
  method: "POST",
  body: { name: "自定义标签", color: "#2563eb" },
});
check("创建标签", r.status === 201, r.status);
r = await jf("/milestones", {
  token,
  method: "POST",
  body: { title: "一个里程碑", date: "2026-06-01" },
});
check("创建里程碑", r.status === 201, r.status);

// 4. 影响清单
r = await jf("/me/account/deletion-plan", { token });
check("影响清单 200", r.status === 200, r.status);
check("清单记忆数=1", r.data.willDelete.memories === 1, r.data.willDelete.memories);
check("清单媒体数=1", r.data.willDelete.media === 1, r.data.willDelete.media);
check("清单目标数=1", r.data.willDelete.goals === 1, r.data.willDelete.goals);
check("清单标签数=1", r.data.willDelete.tags === 1, r.data.willDelete.tags);
check("清单里程碑数=1", r.data.willDelete.milestones === 1, r.data.willDelete.milestones);
check("存储文件数>=1", r.data.storageFiles >= 1, r.data.storageFiles);
check("有保留项说明", Array.isArray(r.data.willRetain) && r.data.willRetain.length > 0);

// 5. 错误密码拒绝
r = await jf("/me/account", { token, method: "DELETE", body: { password: "wrongpassword" } });
check("错误密码返回 401", r.status === 401, r.status);
let stillThere = true;
try {
  await access(filePath);
} catch {
  stillThere = false;
}
check("删除失败后文件仍在", stillThere);

// 6. 正确密码删除
r = await jf("/me/account", { token, method: "DELETE", body: { password: PWD } });
check("正确密码删除 200", r.status === 200, r.status);
check("返回 ok", r.data?.ok === true);

// 7. 数据与文件清理
let fileGone = false;
try {
  await access(filePath);
} catch {
  fileGone = true;
}
check("存储文件已删除", fileGone);

r = await jf("/memories", { token });
check("旧令牌访问 401", r.status === 401, r.status);

r = await jf("/auth/login", { method: "POST", body: { phone, password: PWD } });
check("账号删除后登录 401", r.status === 401, r.status);

// 8. 审计保留且不含敏感内容
const conn = await mysql.createConnection({
  host: "127.0.0.1",
  user: "root",
  password: "123456",
  database: "liuji",
  allowPublicKeyRetrieval: true,
});
const [audit] = await conn.execute(
  "SELECT action, result, details FROM audit_logs WHERE user_id = ? AND action = ?",
  [userId, "account.delete"],
);
check("审计日志保留", audit.length === 1 && audit[0].action === "account.delete");
check("审计不含密码", !JSON.stringify(audit[0]).includes(PWD));
const [u] = await conn.execute("SELECT id FROM users WHERE id = ?", [userId]);
check("用户记录已删除", u.length === 0);
await conn.end();

console.log(`\n共 ${pass} 项断言通过`);
if (process.exitCode) process.exit(process.exitCode);
