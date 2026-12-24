/**
 * 备份导入端到端验证：
 * preview 不写库、跨账号 merge 新增与同名标签冲突、媒体缺失跳过、本人恢复 id 冲突、
 * overwrite 覆盖、未来版本与损坏文件拒绝。
 * 运行：node scripts/verify-import.mjs
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "http://localhost:3000";
const API = BASE + "/api";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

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

async function uploadImage(token) {
  const imgBytes = await readFile(path.join(root, "public/images/project.jpg"));
  const form = new FormData();
  form.append("file", new Blob([imgBytes], { type: "image/jpeg" }), "p.jpg");
  form.append("purpose", "memory");
  const res = await fetch(API + "/media", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return (await res.json()).media.id;
}

async function register(prefix) {
  const r = await jf("/auth/register", {
    method: "POST",
    body: {
      phone: prefix + String(Date.now() + Math.floor(Math.random() * 1000)).slice(-8),
      password: "test1234abcd",
      displayName: prefix,
    },
  });
  return { token: r.data.accessToken, id: r.data.user.id };
}

const doImport = (token, mode, backup) =>
  jf("/me/import", { token, method: "POST", body: { mode, backup } });

// ---- 源账号 A ----
const A = await register("139");
const mediaA = await uploadImage(A.token);
const memA = (await jf("/memories", {
  token: A.token,
  method: "POST",
  body: { mediaId: mediaA, capturedAt: new Date().toISOString(), title: "源记忆", mood: "开心", tag: "标签" },
})).data;
await jf("/goals", { token: A.token, method: "POST", body: { title: "源目标", progress: 30, color: "#123456" } });
await jf("/milestones", { token: A.token, method: "POST", body: { title: "源里程碑", date: "2026-06-01" } });
await jf("/tags", { token: A.token, method: "POST", body: { name: "源标签", color: "#2563eb" } });

const [goalRows, msRows, tagRows] = await Promise.all([
  jf("/goals", { token: A.token }),
  jf("/milestones", { token: A.token }),
  jf("/tags", { token: A.token }),
]);
const backup = {
  schemaVersion: 1,
  profile: { id: A.id },
  goals: goalRows.data.items,
  milestones: msRows.data.items,
  tags: tagRows.data.items,
  memories: [memA],
};

// ---- 跨账号 B ----
const B = await register("138");

// 1. preview
let r = await doImport(B.token, "preview", backup);
check("preview 200 且识别为跨账号", r.status === 200 && r.data.isOwnBackup === false);
check("preview 目标为 insert", r.data.items.some((i) => i.entity === "goals" && i.status === "insert"));
check("preview 记忆媒体缺失 skip", r.data.items.some((i) => i.entity === "memories" && i.reason === "media_missing"));
let bGoals = await jf("/goals", { token: B.token });
check("preview 后 B 数据未变", bGoals.data.items.length === 0);

// 2. 首次 merge
r = await doImport(B.token, "merge", backup);
check("merge 200", r.status === 200);
check("merge insert>=3", r.data.summary.insert >= 3, r.data.summary.insert);
bGoals = await jf("/goals", { token: B.token });
check("merge 后 B 目标增加", bGoals.data.items.length === goalRows.data.items.length);
check("媒体缺失记忆未进入 B", (await jf("/memories", { token: B.token })).data.items.length === 0);

// 3. 跨账号重复同名标签 → name_exists 冲突
const dupTagBackup = {
  schemaVersion: 1,
  profile: { id: A.id },
  goals: [],
  milestones: [],
  tags: [{ id: crypto.randomUUID(), name: "源标签", color: "#000000" }],
  memories: [],
};
r = await doImport(B.token, "merge", dupTagBackup);
check("跨账号同名标签冲突", r.data.items.some((i) => i.entity === "tags" && i.status === "conflict" && i.reason === "name_exists"));

// 4. B 拥有媒体时记忆可导入（跨账号，生成新 id）
const mediaB = await uploadImage(B.token);
const memBackup = {
  schemaVersion: 1,
  profile: { id: A.id },
  goals: [],
  milestones: [],
  tags: [],
  memories: [{ id: crypto.randomUUID(), mediaId: mediaB, capturedAt: new Date().toISOString(), title: "B 媒体记忆", note: null, location: null, mood: "平静", tag: null }],
};
r = await doImport(B.token, "merge", memBackup);
check("媒体存在时记忆 insert", r.data.items.some((i) => i.entity === "memories" && i.status === "insert"));

// 5. 本人 A 恢复：数据仍在，全部 id 冲突
r = await doImport(A.token, "merge", backup);
check("本人备份识别 isOwnBackup", r.data.isOwnBackup === true);
check("本人恢复全部 id 冲突", r.data.summary.insert === 0 && r.data.summary.conflict >= 3, r.data.summary);

// 6. overwrite 覆盖 B
await jf("/goals", { token: B.token, method: "POST", body: { title: "额外目标", progress: 0 } });
r = await doImport(B.token, "overwrite", backup);
check("overwrite 200", r.status === 200);
bGoals = await jf("/goals", { token: B.token });
check("overwrite 仅保留备份目标", bGoals.data.items.length === goalRows.data.items.length && !bGoals.data.items.some((g) => g.title === "额外目标"));

// 7. 错误处理
check("未来版本拒绝 400", (await doImport(B.token, "merge", { ...backup, schemaVersion: 99 })).status === 400);
check("非对象备份 422", (await jf("/me/import", { token: B.token, method: "POST", body: { mode: "merge", backup: "no" } })).status === 422);
check("实体非数组 422", (await doImport(B.token, "merge", { schemaVersion: 1, goals: "x", milestones: [], tags: [], memories: [] })).status === 422);

console.log(`\n共 ${pass} 项断言通过`);
if (process.exitCode) process.exit(process.exitCode);
