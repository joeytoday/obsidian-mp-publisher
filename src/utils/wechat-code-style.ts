import { parseCssString } from './css-props';

const NBSP = String.fromCharCode(0x00A0);

/**
 * juice 内联之后，再强制把微信端最容易丢失/被覆盖的代码块样式写回内联。
 *
 * 背景：
 * - 主题里的 `pre { white-space: pre-wrap }` 会被 juice 内联到 <pre>，导致长行换行；
 * - 微信编辑器会清洗/重写 `white-space`、`width` 等排版属性；
 * - WeMD 的做法是在 juice 之后用正则再补一遍（packages/core/src/ThemeProcessor.ts）。
 *
 * 这里做同样的事，并把 NBSP 字符转成 `&nbsp;` 实体。
 * 只在复制路径（inline 模式）调用；发布路径（blocks 模式）保留旧结构。
 */
export function enforceWechatCodeBlockStyles(html: string): string {
	// 没有代码块就不做 DOM 往返，避免影响纯图文文章
	if (!html.includes('<pre')) return html;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const root = doc.body.firstElementChild as HTMLElement | null;
	if (!root) return html;

	root.querySelectorAll('pre').forEach(pre => {
		const preEl = pre as HTMLElement;
		preEl.setCssProps(parseCssString(
			'overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: pre;',
		));

		preEl.querySelectorAll(':scope > code').forEach(code => {
			(code as HTMLElement).setCssProps(parseCssString(
				'display: block; white-space: pre; min-width: max-content; '
				+ 'overflow-x: auto; text-align: left; letter-spacing: 0; word-spacing: 0;',
			));
		});
	});

	return root.innerHTML.split(NBSP).join('&nbsp;');
}
