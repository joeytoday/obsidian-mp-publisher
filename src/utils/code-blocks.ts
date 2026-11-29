import { convertCodeBlockLinesAsBlocks } from './code-blocks-legacy';
import { collectTextNodes } from './text-nodes';

const NBSP = String.fromCharCode(0x00A0);

export type CodeBlockMode = 'inline' | 'blocks';

/**
 * 代码块转换，按目标路径分两种模式：
 *
 * - inline（复制到公众号编辑器）：
 *   保持 <pre><code> 单一行内文本流。tab 和行首缩进 → NBSP，换行 → <br>；
 *   行内空格保留普通空格，由 code 上的 white-space: pre 保留。
 *   超长行把 code 撑宽，再由 pre 的 overflow-x 横向滚动。
 *   对齐 WeMD / 微信官方规范 1.8 的 goodcase。
 *
 * - blocks（发布到公众号草稿 API）：
 *   保留旧的逐行 <section> + padding-left 方案。草稿保存会折叠 NBSP，
 *   仅靠空格字符不可靠，必须用 padding-left 作为缩进载体。
 */
export function convertCodeBlockLines(
	container: HTMLElement,
	mode: CodeBlockMode = 'inline',
): void {
	if (mode === 'blocks') {
		convertCodeBlockLinesAsBlocks(container);
		return;
	}

	container.querySelectorAll('pre code').forEach(codeEl => {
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

		// 3) 只把行首缩进换成 NBSP，行内空格保持普通空格。
		//    white-space: pre 会保留它们；全转 NBSP 会让读者复制代码时拿到一长串 NBSP。
		const walker = doc.createTreeWalker(
			codeEl,
			NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
		);
		let atLineStart = true;
		let node: Node | null;
		while ((node = walker.nextNode())) {
			if (node.nodeType === Node.ELEMENT_NODE) {
				if (node.nodeName === 'BR') atLineStart = true;
				continue;
			}

			const textNode = node as Text;
			const text = textNode.textContent || '';
			if (!text) continue;

			if (atLineStart) {
				const leading = text.match(/^ +/);
				if (leading) {
					textNode.textContent = NBSP.repeat(leading[0].length) + text.slice(leading[0].length);
				}
				// 整段只有缩进（空格/NBSP）时，下一段仍算行首
				atLineStart = text.replace(/^ +/, '').split(NBSP).join('').length === 0;
			}
		}

		// 4) 去掉 MarkdownRenderer 末尾多出的 <br>（可能落在高亮 span 内）
		trimTrailingBr(codeEl as HTMLElement);
	});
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
