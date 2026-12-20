export const WECHAT_DIGEST_LIMIT = 120;

export function getDigestError(digest: string): string {
    // 按 Unicode 码点计数，避免把一个非 BMP 字符按两个 UTF-16 单元计算。
    const length = Array.from(digest).length;
    return length > WECHAT_DIGEST_LIMIT
        ? `文章摘要共 ${length} 字，请将「描述」缩短到 ${WECHAT_DIGEST_LIMIT} 字以内，或清空后重试。`
        : '';
}
