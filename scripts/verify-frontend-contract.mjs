/**
 * 前端接线契约端到端验证：
 * 注册/登录态、媒体上传、记忆与目标 CRUD、乐观锁冲突、query token 鉴权图片、登出。
 * 运行：node scripts/verify-frontend-contract.mjs
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://localhost:3000/api';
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

async function jsonFetch(p, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, {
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
  return { status: res.status, data, headers: res.headers };
}

// 1. 未认证访问被拒
let r = await jsonFetch('/memories');
check('无 token 访问 /memories 返回 401', r.status === 401, r.status);

// 2. 注册
const phone = '139' + String(Date.now()).slice(-8);
const password = 'test1234abcd';
r = await jsonFetch('/auth/register', {
  method: 'POST',
  body: { phone, password, displayName: '端到端同学' },
});
check('注册返回 200/201', r.status === 200 || r.status === 201, r.status);
const access = r.data?.accessToken;
const refresh = r.data?.refreshToken;
check('注册返回 access/refresh', !!access && !!refresh);
check('注册返回用户信息', r.data?.user?.displayName === '端到端同学');

// 3. 当前用户
r = await jsonFetch('/auth/me', { token: access });
check('GET /auth/me 成功且手机号一致', r.status === 200 && r.data.phone === phone);

// 4. 上传图片
const imgBytes = await readFile(path.join(root, 'public/images/project.jpg'));
const form = new FormData();
form.append('file', new Blob([imgBytes], { type: 'image/jpeg' }), 'project.jpg');
form.append('purpose', 'memory');
const upRes = await fetch(BASE + '/media', {
  method: 'POST',
  headers: { Authorization: `Bearer ${access}` },
  body: form,
});
const up = await upRes.json();
check('上传图片返回 201', upRes.status === 201, upRes.status);
const mediaId = up.media?.id;
check('返回 media id 与尺寸', !!mediaId && up.media.width > 0 && up.media.height > 0);

// 5. 创建记忆
r = await jsonFetch('/memories', {
  token: access,
  method: 'POST',
  body: {
    mediaId,
    capturedAt: new Date('2026-12-16').toISOString(),
    title: '端到端测试记忆',
    note: '验证完整链路',
    location: '测试地点',
    mood: '充实',
    tag: '项目实践',
  },
});
check('创建记忆 201', r.status === 201, r.status);
const mem = r.data;
check('记忆 version=1 且 src 为鉴权路径', mem.version === 1 && mem.src === `/api/media/${mediaId}/content`);
const memoryId = mem.id;

// 6. 列表
r = await jsonFetch('/memories?limit=100', { token: access });
check('记忆列表包含新建项', r.status === 200 && r.data.items.some((i) => i.id === memoryId));

// 7. query token 读取图片
const imgRes = await fetch(
  BASE + `/media/${mediaId}/content?access_token=${encodeURIComponent(access)}`,
);
const imgBuf = Buffer.from(await imgRes.arrayBuffer());
check(
  'query token 读取图片 200',
  imgRes.status === 200 && imgBuf.length > 0 && imgRes.headers.get('content-type') === 'image/jpeg',
);
const noTok = await fetch(BASE + `/media/${mediaId}/content`);
check('无 token 读图片 401', noTok.status === 401, noTok.status);

// 8. 更新与乐观锁
r = await jsonFetch(`/memories/${memoryId}`, {
  token: access,
  method: 'PUT',
  body: { title: '更新后的标题', version: 1 },
});
check('更新记忆 version→2', r.status === 200 && r.data.version === 2 && r.data.title === '更新后的标题');
r = await jsonFetch(`/memories/${memoryId}`, {
  token: access,
  method: 'PUT',
  body: { title: '冲突', version: 1 },
});
check('旧 version 冲突 409', r.status === 409, r.status);

// 9. 目标 CRUD
r = await jsonFetch('/goals', {
  token: access,
  method: 'POST',
  body: {
    title: '端到端目标',
    category: '项目实践',
    deadline: '12 月 30 日',
    progress: 0,
    next: '第一步',
    color: '#d97b55',
  },
});
check('创建目标 200/201', r.status === 200 || r.status === 201, r.status);
const goal = r.data;
check('目标 version=1', goal.version === 1);
r = await jsonFetch('/goals', { token: access });
check('目标列表含新建', r.data.items.some((g) => g.id === goal.id));
r = await jsonFetch(`/goals/${goal.id}`, {
  token: access,
  method: 'PUT',
  body: { progress: 50, version: 1 },
});
check('推进目标 version→2 progress=50', r.status === 200 && r.data.version === 2 && r.data.progress === 50);
r = await jsonFetch(`/goals/${goal.id}`, { token: access, method: 'DELETE' });
check('删除目标 204', r.status === 204, r.status);

// 10. 删除记忆
r = await jsonFetch(`/memories/${memoryId}`, { token: access, method: 'DELETE' });
check('删除记忆 204', r.status === 204, r.status);

// 11. 登出
r = await jsonFetch('/auth/logout', {
  token: access,
  method: 'POST',
  body: { refreshToken: refresh },
});
check('登出成功', r.status === 200 || r.status === 204, r.status);

console.log(`\n共 ${pass} 项断言通过`);
if (process.exitCode) process.exit(process.exitCode);
