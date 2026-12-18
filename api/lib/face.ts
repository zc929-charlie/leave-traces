import { capabilities } from "./capabilities";
import { err } from "./errors";

/**
 * 人脸模型适配层。
 * 平台当前未供给人脸检测/向量化模型（FACE_MODEL_URL 未配置），
 * 因此所有真实检测入口在此明确返回 503 FACE_MODEL_UNAVAILABLE ——
 * 绝不退回随机、固定或伪造的相似度。
 * 供给模型后在此实现真实调用（检测人脸数量、提取 embedding）。
 */
export class FaceModelUnavailable extends Error {
  constructor() {
    super("FACE_MODEL_UNAVAILABLE");
    this.name = "FaceModelUnavailable";
  }
}

export function assertFaceModelAvailable(): void {
  if (!capabilities().face) {
    throw err.unavailable(
      "FACE_MODEL_UNAVAILABLE",
      "人脸模型未配置或不可用，请稍后再试",
    );
  }
}

export function assertEmotionModelAvailable(): void {
  if (!capabilities().emotion) {
    throw err.unavailable(
      "EMOTION_MODEL_UNAVAILABLE",
      "表情线索模型未配置或不可用，请稍后再试",
    );
  }
}

/** 匹配阈值（真实模型供给后按模型标定）。 */
export const FACE_MATCH_THRESHOLD = 0.75;
