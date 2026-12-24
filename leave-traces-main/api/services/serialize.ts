/** 通用序列化：Date → ISO 8601 UTC 字符串。 */
export function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

export function isoReq(d: Date): string {
  return d.toISOString();
}

/** 不透明游标编码/解码（keyset 分页用 createdAt+id）。 */
export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.getTime(), id])).toString("base64url");
}

export function decodeCursor(cursor: string): { ts: number; id: string } | null {
  try {
    const [ts, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (typeof ts === "number" && typeof id === "string") return { ts, id };
    return null;
  } catch {
    return null;
  }
}
