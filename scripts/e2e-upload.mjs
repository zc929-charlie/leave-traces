// 端到端验证：登录 → 标准 fetch/FormData 上传 → 输出结果
// 用法：node scripts/e2e-upload.mjs
const base = process.env.API_BASE ?? "http://localhost:3000";

const login = await fetch(`${base}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ phone: "13900000001", password: "test1234abcd" }),
});
if (!login.ok) throw new Error(`登录失败 ${login.status}`);
const auth = await login.json();
const token = auth.accessToken;
console.log("登录成功，token 长度", token.length);

const imgPath = new URL(
  "../public/images/study.jpg",
  import.meta.url,
);
const bytes = await fsReadFile(imgPath);
const blob = new Blob([bytes], { type: "image/jpeg" });
const fd = new FormData();
fd.append("file", blob, "study.jpg");
fd.append("purpose", "memory");

const res = await fetch(`${base}/api/media`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
  body: fd,
});
const text = await res.text();
console.log("上传状态", res.status);
console.log("响应", text);

async function fsReadFile(u) {
  const fs = await import("node:fs/promises");
  return fs.readFile(u);
}
