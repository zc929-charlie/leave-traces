/**
 * consent.ts — 分项授权落库 helper。
 * 设置页每次授权变更，都同步为 consent_grants 中一条可审计记录；
 * 同一 (user, scope) 再次变更时更新 granted 并自增 version。
 */
import { sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { consentGrants } from "@db/schema";

export async function syncConsentGrant(
  userId: string,
  scope: string,
  granted: boolean,
  source = "settings",
) {
  await getDb()
    .insert(consentGrants)
    .values({
      id: crypto.randomUUID(),
      userId,
      scope,
      granted,
      source,
    })
    .onDuplicateKeyUpdate({
      set: {
        granted,
        source,
        version: sql`${consentGrants.version} + 1`,
      },
    });
}

/** 批量同步一组授权。 */
export async function syncConsents(
  userId: string,
  entries: Array<{ scope: string; granted: boolean }>,
  source = "settings",
) {
  for (const e of entries) {
    await syncConsentGrant(userId, e.scope, e.granted, source);
  }
}
