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

function splitPadding(padding: string, fallback = '16px'): { top: string; right: string; bottom: string; left: string } {
	const parts = (padding || fallback).trim().split(/\s+/);
	if (parts.length === 1) return { top: parts[0], right: parts[0], bottom: parts[0], left: parts[0] };
	if (parts.length === 2) return { top: parts[0], right: parts[1], bottom: parts[0], left: parts[1] };
	if (parts.length === 3) return { top: parts[0], right: parts[1], bottom: parts[2], left: parts[1] };
	return { top: parts[0], right: parts[1], bottom: parts[2], left: parts[3] };
}

function halfLength(value: string): string {
	const match = value.match(/^(-?\d+(?:\.\d+)?)([a-z%]*)$/i);
	if (!match) return value;
	return `${parseFloat(match[1]) / 2}${match[2]}`;
}

/**
 * 发布到公众号草稿 API 的代码块结构。
 *
 * 微信文章渲染器和编辑器不是同一条链：
 * - 编辑器的 goodcase 可以用 <pre style="overflow-x:auto"> + white-space:pre；
 * - 草稿 API / 文章页会忽略 white-space、折叠普通空格，并对
 *   .rich_media_content 里的元素加 max-width:100% 限制。
 *
 * 所以这里在 juice 内联之后把 <pre><code> 转成：
 *   外层 <section overflow-x:auto>      负责滚动
 *   内层 <section width:max-content>    负责撑到最长行（nowrap）
 * 空格必须是 &nbsp; 实体，换行必须是 <br>（由 convertCodeBlockLines('api') 准备）。
 */
export function prepareWechatApiCodeBlocks(html: string): string {
	if (!html.includes('<pre')) return html;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const root = doc.body.firstElementChild as HTMLElement | null;
	if (!root) return html;

	root.querySelectorAll('pre').forEach(pre => {
		const preEl = pre as HTMLElement;
		const codeEl = preEl.querySelector(':scope > code') as HTMLElement | null;
		const preStyle = preEl.style;
		const codeStyle = codeEl?.style;

		const outer = doc.createElement('section');
		const inner = doc.createElement('section');

		// 外层只负责滚动；背景和横向内边距放到内层，避免滚动区域右侧留白被裁掉。
		outer.style.setProperty('overflow-x', 'auto');
		outer.style.setProperty('-webkit-overflow-scrolling', 'touch');
		outer.style.setProperty('max-width', '100%');
		outer.style.setProperty('box-sizing', 'border-box');
		outer.style.setProperty('font-size', '0');
		outer.style.setProperty('line-height', '0');

		// 内层是真正的代码盒：按最长行撑开，nowrap 防止被文章页改回折行。
		inner.style.setProperty('display', 'inline-block');
		inner.style.setProperty('width', 'max-content');
		inner.style.setProperty('min-width', '100%');
		inner.style.setProperty('max-width', 'none');
		inner.style.setProperty('box-sizing', 'border-box');
		inner.style.setProperty('white-space', 'nowrap');
		inner.style.setProperty('word-break', 'normal');
		inner.style.setProperty('overflow-wrap', 'normal');
		inner.style.setProperty('text-align', 'left');
		inner.style.setProperty('letter-spacing', '0');
		inner.style.setProperty('word-spacing', '0');

		const padding = splitPadding(preStyle.getPropertyValue('padding'));
		inner.style.setProperty('padding', `${padding.top} ${padding.right} ${padding.bottom} ${padding.left}`);

		// 背景/边框/圆角/阴影放在外层滚动容器：背景固定覆盖可视区域，
		// 内层文字横向滚动时右侧不会出现没有底色的空白。
		['background', 'background-color', 'border', 'border-radius', 'box-shadow'].forEach(prop => {
			const value = preStyle.getPropertyValue(prop);
			if (value) outer.style.setProperty(prop, value);
		});

		// 字体/颜色：code 优先，inherit 时回退到 pre。
		['font-family', 'font-size', 'line-height', 'color', 'tab-size'].forEach(prop => {
			const fromCode = codeStyle?.getPropertyValue(prop) || '';
			const fromPre = preStyle.getPropertyValue(prop);
			const value = fromCode && fromCode !== 'inherit' ? fromCode : fromPre;
			if (value) inner.style.setProperty(prop, value);
		});

		// 把 pre 的内容搬进内层，拆掉 code 壳。
		Array.from(preEl.childNodes).forEach(child => {
			if (child === codeEl) {
				while (child.firstChild) inner.appendChild(child.firstChild);
			} else {
				inner.appendChild(child);
			}
		});

		// macOS 圆点那行是 inline-block + width:100%；在 nowrap 盒里会把第一行代码
		// 一起吞进同一行，所以去掉宽度并强制换行。
		const first = inner.firstElementChild as HTMLElement | null;
		if (first && first.tagName === 'SPAN' && first.style.display === 'inline-block') {
			first.style.setProperty('width', 'auto');
			first.after(doc.createElement('br'));
		}

		outer.appendChild(inner);

		// 微信文章页会丢掉 section 的 margin，导致相邻代码块贴在一起。
		// 用 wrapper 的 padding 代替 margin：padding 不会折叠，也更不容易被清洗。
		// 取原 margin 上下值的一半，两个相邻代码块之间正好拼回原来的间距。
		const wrapper = doc.createElement('section');
		const marginBox = splitPadding(preStyle.getPropertyValue('margin'), '0');
		const top = halfLength(marginBox.top);
		const bottom = halfLength(marginBox.bottom);
		if (top !== 'auto' && bottom !== 'auto') {
			wrapper.style.setProperty('padding', `${top} 0 ${bottom}`);
		}
		const fontSize = preStyle.getPropertyValue('font-size');
		if (fontSize) wrapper.style.setProperty('font-size', fontSize);
		wrapper.style.setProperty('line-height', '0');
		wrapper.appendChild(outer);
		preEl.replaceWith(wrapper);
	});

	return root.innerHTML.split(NBSP).join('&nbsp;');
}
