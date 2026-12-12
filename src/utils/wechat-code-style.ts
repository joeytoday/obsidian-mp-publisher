import { parseCssString } from './css-props';

const NBSP = String.fromCharCode(0x00A0);

export const DEFAULT_CODE_FONT_FAMILY =
	'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

// 这些样式必须内联进导出到微信的 HTML（不能依赖 class），集中定义。
const CODE_OUTER_STYLE: Record<string, string> = {
	'overflow-x': 'auto',
	'-webkit-overflow-scrolling': 'touch',
	'max-width': '100%',
	'box-sizing': 'border-box',
};

const CODE_INNER_STYLE: Record<string, string> = {
	display: 'block',
	width: 'max-content',
	'min-width': '100%',
	'max-width': 'none',
	'box-sizing': 'border-box',
	'white-space': 'nowrap',
	'word-break': 'normal',
	'overflow-wrap': 'normal',
	'text-align': 'left',
	'letter-spacing': '0',
	'word-spacing': '0',
};

const CODE_HEADER_STYLE: Record<string, string> = { width: 'auto' };

/**
 * 解析代码块字体：code 优先，其次 pre，都没有时回退等宽字体。
 * 复制路径依赖 <pre> 的浏览器默认等宽字体，粘到微信后可能被覆盖，
 * 所以两条路径都要显式写 font-family。
 */
export function resolveCodeFontFamily(preEl: HTMLElement, codeEl: HTMLElement | null): string {
	const codeFont = codeEl?.style.getPropertyValue('font-family') || '';
	const preFont = preEl.style.getPropertyValue('font-family') || '';
	if (codeFont && codeFont !== 'inherit') return codeFont;
	if (preFont && preFont !== 'inherit') return preFont;
	return DEFAULT_CODE_FONT_FAMILY;
}

/**
 * Obsidian 的 token class → GitHub Dark 配色。
 * 主题的 .hljs-* 规则匹配不到 Obsidian 的 token class，所以深色代码块上
 * 直接沿用浅色主题的 token 颜色会对比度很低，看起来像没有高亮。
 */
const DARK_SYNTAX_COLORS: Record<string, string> = {
	keyword: '#ff7b72',
	'selector-tag': '#ff7b72',
	subst: '#ff7b72',
	operator: '#ff7b72',
	important: '#ff7b72',
	string: '#a5d6ff',
	'template-string': '#a5d6ff',
	'template-punctuation': '#a5d6ff',
	doctag: '#a5d6ff',
	comment: '#8b949e',
	quote: '#8b949e',
	number: '#79c0ff',
	boolean: '#79c0ff',
	literal: '#79c0ff',
	variable: '#79c0ff',
	attr: '#79c0ff',
	property: '#79c0ff',
	'property-access': '#79c0ff',
	symbol: '#79c0ff',
	function: '#d2a8ff',
	method: '#d2a8ff',
	builtin: '#ffa657',
	'class-name': '#ffa657',
	type: '#ffa657',
	meta: '#ffa657',
	interpolation: '#ffa657',
	tag: '#7ee787',
	regex: '#7ee787',
	regexp: '#7ee787',
	punctuation: '#c9d1d9',
	'interpolation-punctuation': '#c9d1d9',
};

function parseColorLuminance(color: string): number | null {
	const hex = color.match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/i);
	if (hex) {
		let value = hex[1];
		if (value.length === 3) {
			value = value.split('').map(char => char + char).join('');
		}
		const r = parseInt(value.slice(0, 2), 16);
		const g = parseInt(value.slice(2, 4), 16);
		const b = parseInt(value.slice(4, 6), 16);
		return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
	}

	const rgb = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
	if (rgb) {
		const [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
		return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
	}

	return null;
}

function isDarkBackground(color: string): boolean {
	const luminance = parseColorLuminance(color);
	return luminance !== null && luminance < 0.5;
}

function getBackgroundColor(element: HTMLElement): string {
	return element.style.getPropertyValue('background-color')
		|| element.style.getPropertyValue('background')
		|| '';
}

/**
 * juice 内联之后，把深色代码块上的 Obsidian token 颜色映射到 GitHub Dark 配色。
 * 用 HTML 字符串处理，避免为了读 computed style 临时创建 <style> 元素。
 */
export function applyWechatDarkSyntaxPalette(html: string): string {
	if (!html.includes('token')) return html;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const root = doc.body.firstElementChild;
	if (!root) return html;

	root.querySelectorAll<HTMLElement>('pre').forEach(preEl => {
		if (!isDarkBackground(getBackgroundColor(preEl))) return;

		preEl.querySelectorAll<HTMLElement>('code span').forEach(span => {
			const color = Array.from(span.classList)
				.map(cls => DARK_SYNTAX_COLORS[cls])
				.find(Boolean);
			if (color) {
				span.setCssProps({ color });
			}
		});
	});

	return root.innerHTML;
}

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
	// 没有代码块/行内代码就不做 DOM 往返，避免影响纯图文文章
	if (!html.includes('<pre') && !html.includes('<code')) return html;

	const parser = new DOMParser();
	const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
	const root = doc.body.firstElementChild;
	if (!root) return html;

	root.querySelectorAll<HTMLElement>('pre').forEach(preEl => {
		const codeEl = preEl.querySelector<HTMLElement>(':scope > code');
		const fontFamily = resolveCodeFontFamily(preEl, codeEl);

		preEl.setCssProps({
			...parseCssString(
				'overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: pre;',
			),
			'font-family': fontFamily,
		});

		if (codeEl) {
			codeEl.setCssProps({
				...parseCssString(
					'display: block; white-space: pre; min-width: max-content; '
					+ 'overflow-x: auto; text-align: left; letter-spacing: 0; word-spacing: 0;',
				),
				'font-family': fontFamily,
			});
		}
	});

	// 行内 <code> 也显式写等宽字体，和 API 路径转成的 <span> 保持一致。
	// 主题显式设置的 font-family 优先。
	root.querySelectorAll<HTMLElement>('code').forEach(codeEl => {
		if (codeEl.closest('pre')) return;
		const font = codeEl.style.getPropertyValue('font-family');
		if (!font || font === 'inherit') {
			codeEl.setCssProps({ 'font-family': DEFAULT_CODE_FONT_FAMILY });
		}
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
	const root = doc.body.firstElementChild;
	if (!root) return html;

	root.querySelectorAll<HTMLElement>('pre').forEach(preEl => {
		const codeEl = preEl.querySelector<HTMLElement>(':scope > code');
		// 普通 <pre>（没有直接 <code> 子元素）不是代码块，保留原样，
		// 否则它的换行和缩进会被 nowrap 段结构吞掉。
		if (!codeEl) return;
		const preStyle = preEl.style;
		const codeStyle = codeEl.style;

		const outer = doc.createElement('section');
		const inner = doc.createElement('section');

		// 外层只负责滚动；不设置 font-size/line-height:0，否则内层依赖继承时
		// 代码字号会变成 0。内层用 block（不是 inline-block），也不需要靠清零
		// 来消除基线间隙。
		outer.setCssProps(CODE_OUTER_STYLE);

		// 内层是真正的代码盒：按最长行撑开，nowrap 防止被文章页改回折行。
		inner.setCssProps(CODE_INNER_STYLE);

		const padding = splitPadding(preStyle.getPropertyValue('padding'));
		inner.setCssProps({
			padding: `${padding.top} ${padding.right} ${padding.bottom} ${padding.left}`,
		});

		// 背景/边框/圆角/阴影放在外层滚动容器：背景固定覆盖可视区域，
		// 内层文字横向滚动时右侧不会出现没有底色的空白。
		const chromeProps: Record<string, string> = {};
		['background', 'background-color', 'border', 'border-radius', 'box-shadow'].forEach(prop => {
			const value = preStyle.getPropertyValue(prop);
			if (value) chromeProps[prop] = value;
		});
		outer.setCssProps(chromeProps);

		// 字体/颜色：code 优先，inherit 时回退到 pre；都没有时用等宽字体兜底，
		// 因为移除 <pre> 后浏览器不再自动套 monospace。
		const typography: Record<string, string> = {};
		['font-size', 'line-height', 'color', 'tab-size'].forEach(prop => {
			const fromCode = codeStyle?.getPropertyValue(prop) || '';
			const fromPre = preStyle.getPropertyValue(prop);
			const value = fromCode && fromCode !== 'inherit' ? fromCode : fromPre;
			if (value) typography[prop] = value;
		});
		typography['font-family'] = resolveCodeFontFamily(preEl, codeEl);
		inner.setCssProps(typography);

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
		const first = inner.firstElementChild;
		if (first instanceof HTMLElement && first.tagName === 'SPAN' && first.style.display === 'inline-block') {
			first.setCssProps(CODE_HEADER_STYLE);
			if (first.nextSibling?.nodeName !== 'BR') {
				first.after(doc.createElement('br'));
			}
		}

		outer.appendChild(inner);

		// 微信文章页会丢掉 section 的 margin，导致相邻代码块贴在一起。
		// 用 wrapper 的 padding 代替 margin：padding 不会折叠，也更不容易被清洗。
		// 取原 margin 上下值的一半，两个相邻代码块之间正好拼回原来的间距。
		// 不要把 line-height 设为 0，内层需要继承主题的行高。
		const wrapper = doc.createElement('section');
		const marginBox = splitPadding(preStyle.getPropertyValue('margin'), '0');
		const top = halfLength(marginBox.top);
		const bottom = halfLength(marginBox.bottom);
		const wrapperProps: Record<string, string> = {};
		if (top !== 'auto' && bottom !== 'auto') {
			wrapperProps.padding = `${top} 0 ${bottom}`;
		}
		const fontSize = preStyle.getPropertyValue('font-size');
		if (fontSize) wrapperProps['font-size'] = fontSize;
		wrapper.setCssProps(wrapperProps);
		wrapper.appendChild(outer);
		preEl.replaceWith(wrapper);
	});

	// 装饰标记只用于剪贴板 text/plain 过滤，不进入最终 API HTML。
	root.querySelectorAll('[data-mp-decoration]').forEach(node => node.removeAttribute('data-mp-decoration'));

	return root.innerHTML.split(NBSP).join('&nbsp;');
}
