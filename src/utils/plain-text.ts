/**
 * 生成剪贴板的 text/plain 时，移除只用于装饰的节点
 * （例如代码块上方的 macOS 圆点和它后面的换行）。
 * 富文本 HTML 不受影响，圆点仍然保留。
 */
export function getPlainTextWithoutDecorations(element: HTMLElement): string {
	const clone = element.cloneNode(true) as HTMLElement;
	clone.querySelectorAll('[data-mp-decoration]').forEach(node => node.remove());
	return clone.textContent || '';
}
