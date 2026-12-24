/**
 * local-store.ts — 本地受控磁盘存储（非平台环境使用）
 *
 * 当平台对象存储的环境变量未供给时，由 object-store 选择本实现：
 * 文件写入项目根下 .local-data/storage，读取必须经过鉴权的媒体接口，
 * 不对外暴露永久公开地址，满足"私有对象存储或受控文件存储"的要求。
 *
 * 注意：这是真实的磁盘持久化，不是内存模拟；服务重启后文件仍然存在。
 */
import fs from "fs/promises";
import path from "path";

export class LocalObjectStore {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = rootDir;
  }

  /** 校验 key：只允许相对路径，禁止穿越、反斜杠和控制字符。 */
  private resolveSafe(key: string): string {
    if (!key || typeof key !== "string") {
      throw new Error("存储 key 为空");
    }
    if (key.startsWith("/") || key.includes("\\")) {
      throw new Error("非法存储 key：不能以 / 开头或包含反斜杠");
    }
    if (key.split("/").includes("..")) {
      throw new Error("非法存储 key：不能包含 .. 段");
    }
    if (key.includes("//")) {
      throw new Error("非法存储 key：不能包含 //");
    }
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f]/.test(key)) {
      throw new Error("非法存储 key：包含控制字符");
    }
    const target = path.resolve(this.root, key);
    const rootResolved = path.resolve(this.root);
    if (target !== rootResolved && !target.startsWith(rootResolved + path.sep)) {
      throw new Error("非法存储 key：路径越界");
    }
    return target;
  }

  async uploadFile(input: {
    fileContent: Uint8Array | string;
    fileName: string;
    contentType?: string;
  }): Promise<{ key: string; size: number; contentType: string }> {
    const target = this.resolveSafe(input.fileName);
    const body =
      typeof input.fileContent === "string"
        ? new TextEncoder().encode(input.fileContent)
        : input.fileContent;
    await fs.mkdir(path.dirname(target), { recursive: true });
    // 先写临时文件再改名，避免中断时留下半条有效文件
    const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmp, body);
    await fs.rename(tmp, target);
    return {
      key: input.fileName,
      size: body.byteLength,
      contentType: input.contentType ?? "application/octet-stream",
    };
  }

  async readFile(input: { fileKey: string }): Promise<Uint8Array> {
    const target = this.resolveSafe(input.fileKey);
    const buf = await fs.readFile(target);
    return new Uint8Array(buf);
  }

  async deleteFile(input: { fileKey: string }): Promise<boolean> {
    const target = this.resolveSafe(input.fileKey);
    try {
      await fs.rm(target, { force: true });
    } catch {
      return false;
    }
    return true;
  }

  async exists(input: { fileKey: string }): Promise<boolean> {
    const target = this.resolveSafe(input.fileKey);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }
}
