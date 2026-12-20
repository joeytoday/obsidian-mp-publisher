import { convertCodeBlockLinesAsBlocks } from './code-blocks-legacy';
import { collectTextNodes } from './text-nodes';

const NBSP = String.fromCharCode(0x00A0);

export type CodeBlockMode = 'inline' | 'blocks' | 'api';

/**
 * 代码块转换，按目标路径分模式：
 *
 * - inline（复制到公众号编辑器）：
 *   保持 <pre><code> 单一行内文本流。所有空格/tab → NBSP，换行 → <br>；
 *   微信编辑器会折叠普通空格，NBSP 才能保证单词间距不丢。
 *   超长行把 code 撑宽，再由 pre 的 overflow-x 横向滚动。
 *   对齐 WeMD / 微信官方规范 1.8 的 goodcase。
 *
 * - api（发布到公众号草稿 API）：
 *   所有空格/tab → NBSP，换行 → <br>；这里先保留 pre/code，
 *   juice 之后再由 prepareWechatApiCodeBlocks 转成
 *   <section overflow-x:auto> + <section nowrap> 的微信兼容结构。
 *
 * - blocks（旧发布路径）：
 *   保留旧的逐行 <section> + padding-left 方案，作为兜底。
 */
export function convertCodeBlockLines(
	container: HTMLElement,
	mode: CodeBlockMode = 'inline',
): void {
	if (mode === 'blocks') {
		convertCodeBlockLinesAsBlocks(container);
		return;
	}

	container.querySelectorAll('pre > code').forEach(codeEl => {
		const doc = codeEl.ownerDocument;

		// 1) tab → 两个 NBSP（微信会折叠 tab）
		for (const textNode of collectTextNodes(codeEl)) {
			const text = textNode.textContent || '';
			if (!text.includes('\t')) continue;
			textNode.textContent = text.replace(/\t/g, NBSP + NBSP);
		}

		// 2) 换行 → <br>，保持 pre/code 的单一行内流
		for (const textNode of collectTextNodes(codeEl)) {
			const text = textNode.textContent || '';
			if (!/[\r\n]/.test(text)) continue;

			const lines = text.split(/\r\n?|\n/);
			const fragment = doc.createDocumentFragment();
			lines.forEach((line, index) => {
				if (index > 0) fragment.appendChild(doc.createElement('br'));
				if (line) fragment.appendChild(doc.createTextNode(line));
			});
			textNode.parentNode?.replaceChild(fragment, textNode);
		}

		// 3) 所有普通空格 → NBSP。
		//    微信编辑器/文章渲染器会折叠普通空格，只有 &nbsp; 能保证单词间距。
		for (const textNode of collectTextNodes(codeEl)) {
			const text = textNode.textContent || '';
			if (!text.includes(' ')) continue;
			textNode.textContent = text.replace(/ /g, NBSP);
		}

		// 4) 去掉 MarkdownRenderer 末尾多出的 <br>（可能落在高亮 span 内）
		trimTrailingBr(codeEl as HTMLElement);

		// 5) 如果去掉渲染器尾换行后还剩下 <br>，说明用户刻意保留了末尾空行。
		//    微信会折叠只有 <br> 的空行，补一个 NBSP 让这一行有内容、不被吞掉。
		preserveTrailingBlankLine(codeEl as HTMLElement);
	});

	// 普通 <pre>（没有直接 <code> 子元素）不是代码块，微信也会折叠它的
	// 文本换行和空格。保留 <pre> 本身，只把换行/空格物化成 <br>/NBSP。
	container.querySelectorAll<HTMLElement>('pre').forEach(pre => {
		if (pre.querySelector(':scope > code')) return;
		materializePlainPreWhitespace(pre);
	});
}

function materializePlainPreWhitespace(pre: HTMLElement): void {
	const doc = pre.ownerDocument;

	for (const textNode of collectTextNodes(pre)) {
		let text = textNode.textContent || '';
		if (!text) continue;

		text = text.replace(/\t/g, NBSP + NBSP).replace(/ /g, NBSP);
		if (!/[\r\n]/.test(text)) {
			textNode.textContent = text;
			continue;
		}

		const lines = text.split(/\r\n?|\n/);
		const fragment = doc.createDocumentFragment();
		lines.forEach((line, index) => {
			if (index > 0) fragment.appendChild(doc.createElement('br'));
			if (line) fragment.appendChild(doc.createTextNode(line));
		});
		textNode.parentNode?.replaceChild(fragment, textNode);
	}
}

function lastMeaningfulNode(node: Node): Node | null {
	let last: Node | null = node.lastChild;
	while (last && last.nodeType === Node.TEXT_NODE && !last.textContent) {
		last = last.previousSibling;
	}
	return last;
}

function preserveTrailingBlankLine(codeEl: HTMLElement): void {
	// 尾换行可能落在最后一个高亮 span 里。
	let last = lastMeaningfulNode(codeEl);
	if (last?.nodeType === Node.ELEMENT_NODE && last.nodeName !== 'BR') {
		last = lastMeaningfulNode(last);
	}
	if (last?.nodeName !== 'BR') return;

	// 仅标记插件补入的占位符，让纯文本复制保留用户实际输入的空格。
	const placeholder = codeEl.ownerDocument.createElement('span');
	placeholder.setAttribute('data-mp-decoration', 'code-blank-placeholder');
	placeholder.textContent = NBSP;
	last.parentNode?.insertBefore(placeholder, last.nextSibling);
}

function trimTrailingBr(codeEl: HTMLElement): void {
	let last: Node | null = codeEl.lastChild;
	while (last && last.nodeType === Node.TEXT_NODE && !last.textContent) {
		last = last.previousSibling;
	}
	if (!last) return;

	if (last.nodeName === 'BR') {
		last.parentNode?.removeChild(last);
		return;
	}

	if (last.nodeType === Node.ELEMENT_NODE) {
		const el = last as HTMLElement;
		let inner: Node | null = el.lastChild;
		while (inner && inner.nodeType === Node.TEXT_NODE && !inner.textContent) {
			inner = inner.previousSibling;
		}
		if (inner?.nodeName === 'BR') inner.parentNode?.removeChild(inner);
	}
}
