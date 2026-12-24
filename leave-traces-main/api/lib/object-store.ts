/**
 * object-store.ts — 统一存储抽象层
 *
 * 业务路由只依赖本模块，不直接绑定平台 SDK：
 * - STORAGE_DRIVER=local：强制本地受控磁盘存储（.local-data/storage）
 * - STORAGE_DRIVER=auto（默认）：平台变量齐全时使用平台对象存储，否则回落到本地磁盘存储
 *
 * 两种驱动都实现同一组方法，返回的 key 即实际存储 key；媒体读取仍需经过
 * 鉴权接口，本层不负责权限。
 */
import path from "path";
import { LocalObjectStore } from "./local-store";
import { storage as platformStorage } from "./storage";

export interface StoreUploadInput {
  fileContent: Uint8Array | string;
  fileName: string;
  contentType?: string;
}

export interface StoreUploadResult {
  key: string;
  size: number;
  contentType: string;
}

export interface ObjectStoreDriver {
  uploadFile(input: StoreUploadInput): Promise<StoreUploadResult>;
  readFile(input: { fileKey: string }): Promise<Uint8Array>;
  deleteFile(input: { fileKey: string }): Promise<boolean>;
  exists(input: { fileKey: string }): Promise<boolean>;
}

/** 平台 SDK 适配器：把平台 UploadResult 收敛为统一形状。 */
const platformAdapter: ObjectStoreDriver = {
  async uploadFile(input) {
    const r = await platformStorage.uploadFile(input);
    return { key: r.key, size: r.size, contentType: r.contentType };
  },
  readFile(input) {
    return platformStorage.readFile(input);
  },
  deleteFile(input) {
    return platformStorage.deleteFile(input);
  },
  exists(input) {
    return platformStorage.fileExists(input);
  },
};

let instance: ObjectStoreDriver | null = null;
let currentDriver = "";

export function getObjectStore(): ObjectStoreDriver {
  if (instance) return instance;
  const configured = process.env.STORAGE_DRIVER ?? "auto";
  const platformReady = !!(
    process.env.KIMI_AGENTGW_API_KEY &&
    process.env.KIMI_AGENTGW_BASE_URL &&
    process.env.KIMI_STORAGE_RESOURCE_ID
  );
  if (configured === "auto" && platformReady) {
    instance = platformAdapter;
    currentDriver = "platform";
  } else {
    const root = path.resolve(
      import.meta.dirname,
      "../../.local-data/storage",
    );
    instance = new LocalObjectStore(root);
    currentDriver = "local";
  }
  return instance;
}

/** 当前实际生效的存储驱动名称，仅用于健康检查与日志，不泄露路径细节。 */
export function storageDriverName(): string {
  getObjectStore();
  return currentDriver;
}
