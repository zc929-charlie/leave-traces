/**
 * 收件箱端到端验证：候选影像（含隐私 404 / 确认归属 / 忽略）、
 * 通知（未读数 / 单条已读 / 全部已读）、未来信（创建 / 调度投递 / 取消）。
 * 运行：node scripts/verify-inbox.mjs
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const BASE = 'http://localhost:3000';
const API = BASE + '/api';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

let pass = 0;
function check(name, cond, extra = '') {
  if (!cond) {
    console.error(`FAIL: ${name} ${extra}`);
    process.exitCode = 1;
  } else {
    pass += 1;
    console.log(`PASS ${name}`);
  }
}

async function jf(p, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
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
  const imgBytes = await readFile(path.join(root, 'public/images/project.jpg'));
  const form = new FormData();
  form.append('file', new Blob([imgBytes], { type: 'image/jpeg' }), 'project.jpg');
  form.append('purpose', 'memory');
  const res = await fetch(API + '/media', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const data = await res.json();
  return { status: res.status, mediaId: data.media?.id };
}

// 统一输出 UTC 字面时间，与 Drizzle planetscale 的读写口径一致，避免本地时区偏移
const toUtcSql = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

async function insertCandidate(userId, mediaId, score = 92) {
  const id = crypto.randomUUID();
  const nowUtc = toUtcSql(new Date());
  await conn.execute(
    `INSERT INTO match_candidates (id, user_id, media_id, match_status, match_score, created_at, updated_at)
     VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
    [id, userId, mediaId, score, nowUtc, nowUtc],
  );
  return id;
}

// 调度密钥
const envText = await readFile(path.join(root, '.env'), 'utf8');
const TOKEN_SECRET = /^TOKEN_SECRET=(.+)$/m.exec(envText)[1].trim();

const conn = await mysql.createConnection({
  host: '127.0.0.1',
  user: 'root',
  password: '123456',
  database: 'liuji',
  allowPublicKeyRetrieval: true,
});

// 注册 A（收件箱主人）、B（设备侧上传者）
const ts = Date.now();
const regA = await jf('/auth/register', {
  method: 'POST',
  body: { phone: '138' + String(ts).slice(-8), password: 'test1234abcd', displayName: '收件同学' },
});
check('A 注册成功', regA.status === 201, regA.status);
const tokenA = regA.data.accessToken;
const idA = regA.data.user.id;

const regB = await jf('/auth/register', {
  method: 'POST',
  body: { phone: '139' + String(ts + 1).slice(-8), password: 'test1234abcd', displayName: '设备侧同学' },
});
check('B 注册成功', regB.status === 201, regB.status);
const tokenB = regB.data.accessToken;

console.log('\n-- 候选影像 --');
const up1 = await uploadImage(tokenB);
check('B 上传图片 media1', up1.status === 201 && !!up1.mediaId);
const media1 = up1.mediaId;

const cand1 = await insertCandidate(idA, media1);
let r = await jf('/candidates?status=pending', { token: tokenA });
check('A 看到 pending 候选', r.status === 200 && r.data.items.some((i) => i.id === cand1));
r = await jf('/candidates?status=confirmed', { token: tokenA });
check('confirmed 列表不含待处理候选', !r.data.items.some((i) => i.id === cand1));

// 确认前媒体归属 B，A 无法访问（隐私 404）
const hidden = await fetch(API + `/media/${media1}/content`, {
  headers: { Authorization: `Bearer ${tokenA}` },
});
check('确认前 A 访问该媒体 404', hidden.status === 404, hidden.status);

r = await jf(`/candidates/${cand1}/confirm`, { token: tokenA, method: 'POST' });
check('确认候选 200 且状态 confirmed', r.status === 200 && r.data.matchStatus === 'confirmed', r.status);

const [ownerRows] = await conn.execute('SELECT owner_id FROM media WHERE id = ?', [media1]);
check('确认后媒体归属转移给 A', ownerRows[0].owner_id === idA);

const visible = await fetch(API + `/media/${media1}/content`, {
  headers: { Authorization: `Bearer ${tokenA}` },
});
check('确认后 A 可访问该媒体 200', visible.status === 200, visible.status);

r = await jf(`/candidates/${cand1}/confirm`, { token: tokenA, method: 'POST' });
check('重复确认返回 409', r.status === 409, r.status);

// 第二条候选走忽略
const up2 = await uploadImage(tokenB);
const cand2 = await insertCandidate(idA, up2.mediaId, 78);
r = await jf(`/candidates/${cand2}/ignore`, { token: tokenA, method: 'POST' });
check('忽略候选 200 且状态 ignored', r.status === 200 && r.data.matchStatus === 'ignored', r.status);
r = await jf('/candidates?status=ignored', { token: tokenA });
check('ignored 列表包含 cand2', r.data.items.some((i) => i.id === cand2));

console.log('\n-- 通知 --');
r = await jf('/notifications', { token: tokenA });
check('通知列表含确认通知', r.data.items.some((n) => n.type === 'candidate_confirmed'));
const unreadNotice = r.data.items.find((n) => !n.readAt);
check('存在未读通知', !!unreadNotice);
r = await jf('/notifications/unread-count', { token: tokenA });
check('未读数 >= 1', r.data.count >= 1, r.data.count);

r = await jf(`/notifications/${unreadNotice.id}/read`, { token: tokenA, method: 'POST' });
check('单条已读返回 readAt', r.status === 200 && !!r.data.readAt);
r = await jf('/notifications/read-all', { token: tokenA, method: 'POST' });
check('全部已读 200', r.status === 200);
r = await jf('/notifications/unread-count', { token: tokenA });
check('全部已读后未读数为 0', r.data.count === 0, r.data.count);

console.log('\n-- 未来信 --');
const deliverAt1 = new Date(Date.now() + 7 * 86400_000).toISOString();
r = await jf('/letters', {
  token: tokenA,
  method: 'POST',
  body: { content: '愿你已实现目标。', deliverAt: deliverAt1 },
});
check('创建 waiting 未来信', r.status === 201 && r.data.letterStatus === 'waiting', r.status);
const letter1 = r.data.id;

const deliverAt2 = new Date(Date.now() + 120_000).toISOString();
r = await jf('/letters', {
  token: tokenA,
  method: 'POST',
  body: { content: '这是一封即将到期的信。', deliverAt: deliverAt2 },
});
check('创建第二封信', r.status === 201);
const letter2 = r.data.id;

// 把第二封信投递时间改到过去（UTC 字面时间），触发调度
const pastUtc = toUtcSql(new Date(Date.now() - 10_000));
await conn.execute('UPDATE future_letters SET deliver_at = ? WHERE id = ?', [pastUtc, letter2]);
const tick = await fetch(API + '/internal/scheduler/tick', {
  method: 'POST',
  headers: { 'x-internal-key': TOKEN_SECRET },
});
const tickData = await tick.json();
check('调度 tick 200 且投递 >=1', tick.status === 200 && tickData.deliveredLetters >= 1, tick.status);

r = await jf('/letters', { token: tokenA });
const l2 = r.data.items.find((i) => i.id === letter2);
check('第二封信已 delivered 且有 deliveredAt', l2.letterStatus === 'delivered' && !!l2.deliveredAt);
r = await jf('/notifications', { token: tokenA });
check('信件送达产生通知', r.data.items.some((n) => n.type === 'letter_delivered'));

r = await jf(`/letters/${letter1}/cancel`, { token: tokenA, method: 'POST' });
check('取消 waiting 信 200', r.status === 200 && r.data.letterStatus === 'cancelled', r.status);
r = await jf(`/letters/${letter2}/cancel`, { token: tokenA, method: 'POST' });
check('已 delivered 信不可取消 409', r.status === 409, r.status);

await conn.end();
console.log(`\n共 ${pass} 项断言通过`);
if (process.exitCode) process.exit(process.exitCode);
