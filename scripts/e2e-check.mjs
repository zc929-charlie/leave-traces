// P0 主线端到端验证：上传→读回一致性→创建记忆→列表→隔离→未授权拦截
// 用法：node scripts/e2e-check.mjs
import fs from "node:fs/promises";
import path from "node:path";

const base = process.env.API_BASE ?? "http://localhost:3000";
let pass = 0;
function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    console.error(`  FAIL  ${name} ${extra}`);
    process.exitCode = 1;
  }
}

async function login(phone, password) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, password }),
  });
  if (!r.ok) throw new Error(`登录失败 ${phone} ${r.status}`);
  return r.json();
}

async function register(phone, displayName) {
  const r = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, password: "test1234abcd", displayName }),
  });
  return r;
}

// 账号甲（已存在）
const a = await login("13900000001", "test1234abcd");
const tokA = a.accessToken;
const authA = { Authorization: `Bearer ${tokA}` };

// 1. 上传
const srcBytes = await fs.readFile(
  path.resolve("public/images/study.jpg"),
);
const up = await fetch(`${base}/api/media`, {
  method: "POST",
  headers: authA,
  body: (() => {
    const fd = new FormData();
    fd.append("file", new Blob([srcBytes], { type: "image/jpeg" }), "study.jpg");
    fd.append("purpose", "memory");
    return fd;
  })(),
});
check("上传返回 201", up.status === 201, `got ${up.status}`);
const upJson = await up.json();
const mediaId = upJson.media.id;
check("上传返回尺寸 1200x800", upJson.media.width === 1200 && upJson.media.height === 800);

// 2. 读回内容字节一致
const back = await fetch(`${base}/api/media/${mediaId}/content`, { headers: authA });
check("内容读回 200", back.status === 200);
const backBytes = new Uint8Array(await back.arrayBuffer());
check("读回字节与源文件一致", Buffer.compare(Buffer.from(backBytes), srcBytes) === 0);

// 3. 创建记忆（每次运行用唯一幂等键，保证可重复执行）
const idemKey = "e2e-mem-" + Date.now();
const memBody = {
  mediaId,
  capturedAt: new Date().toISOString(),
  title: "图书馆自习",
  note: "端到端测试记忆",
  location: "图书馆",
  mood: "专注",
  tag: "学习",
};
const mem = await fetch(`${base}/api/memories`, {
  method: "POST",
  headers: { ...authA, "Content-Type": "application/json", "Idempotency-Key": idemKey },
  body: JSON.stringify(memBody),
});
const memJson = await mem.json();
check("创建记忆 201", mem.status === 201, `got ${mem.status}`);

// 4. 记忆列表包含该条
const list = await fetch(`${base}/api/memories?limit=100`, { headers: authA });
const listJson = await list.json();
check("列表含刚创建的记忆", listJson.items.some((m) => m.id === memJson.id));
check("记忆 src 指向鉴权内容地址", memJson.src === `/api/media/${mediaId}/content`);

// 5. 幂等：同一 Idempotency-Key 重复提交不重复创建
const mem2 = await fetch(`${base}/api/memories`, {
  method: "POST",
  headers: { ...authA, "Content-Type": "application/json", "Idempotency-Key": idemKey },
  body: JSON.stringify(memBody),
});
check("幂等重复提交返回同一记忆", (await mem2.json()).id === memJson.id);

// 6. 注册账号乙并验证隔离
await register("13900000002", "测试用户乙");
const b = await login("13900000002", "test1234abcd");
const authB = { Authorization: `Bearer ${b.accessToken}` };
const iso = await fetch(`${base}/api/media/${mediaId}/content`, { headers: authB });
check("乙无法读取甲的媒体（404 隐藏存在性）", iso.status === 404, `got ${iso.status}`);
const isoMem = await fetch(`${base}/api/memories?limit=100`, { headers: authB });
const isoList = await isoMem.json();
check("乙的记忆列表为空", isoList.items.length === 0, `got ${isoList.items.length}`);

// 7. 未授权访问被拦截
const noAuth = await fetch(`${base}/api/memories`);
check("无 token 访问被拒（401）", noAuth.status === 401, `got ${noAuth.status}`);
const noAuthMedia = await fetch(`${base}/api/media/${mediaId}/content`);
check("无 token 读媒体被拒（401）", noAuthMedia.status === 401);

console.log(`\n结果：${pass} 项检查通过`);
if (process.exitCode === 1) console.error("存在失败项");
