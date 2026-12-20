/**
 * 生成剪贴板的 text/plain 时，移除只用于装饰的节点
 * （例如代码块上方的 macOS 圆点和它后面的换行）。
 * 富文本 HTML 不受影响，圆点仍然保留。
 */
export function getPlainTextWithoutDecorations(element: HTMLElement): string {
	const clone = element.cloneNode(true) as HTMLElement;
	clone.querySelectorAll('[data-mp-decoration]').forEach(node => node.remove());
	// 微信富文本用 br 和 NBSP 保留排版，textContent 本身会跳过 br。
	clone.querySelectorAll('pre').forEach(pre => {
		pre.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
		pre.textContent = (pre.textContent || '').replace(/\u00a0/g, ' ');
	});
	return clone.textContent || '';
}
