import { convertCodeBlockLinesAsBlocks } from './code-blocks-legacy';
import { collectTextNodes } from './text-nodes';

const NBSP = String.fromCharCode(0x00A0);

export type CodeBlockMode = 'inline' | 'blocks' | 'api';

/**
 * 代码块转换，按目标路径分模式：
 *
 * - inline（复制到公众号编辑器）：
 *   保持 <pre><code> 单一行内文本流。tab 和行首缩进 → NBSP，换行 → <br>；
 *   行内空格保留普通空格，由 code 上的 white-space: pre 保留。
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

	const allSpaces = mode === 'api';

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

		// 3) 空格处理：
		//    - api：所有空格都转 NBSP，因为微信文章渲染器会折叠普通空格；
		//    - inline：只转行首缩进，行内空格留给 white-space: pre，避免复制代码时
		//      拿到一长串 NBSP。
		if (allSpaces) {
			for (const textNode of collectTextNodes(codeEl)) {
				const text = textNode.textContent || '';
				if (!text.includes(' ')) continue;
				textNode.textContent = text.replace(/ /g, NBSP);
			}
		} else {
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
		}

		// 4) 去掉 MarkdownRenderer 末尾多出的 <br>（可能落在高亮 span 内）
		trimTrailingBr(codeEl as HTMLElement);

		// 5) 如果去掉渲染器尾换行后还剩下 <br>，说明用户刻意保留了末尾空行。
		//    微信会折叠只有 <br> 的空行，补一个 NBSP 让这一行有内容、不被吞掉。
		preserveTrailingBlankLine(codeEl as HTMLElement);
	});
}

function lastMeaningfulNode(node: Node): Node | null {
	let last: Node | null = node.lastChild;
	while (last && last.nodeType === Node.TEXT_NODE && !last.textContent) {
		last = last.previousSibling;
	}
	return last;
}

function preserveTrailingBlankLine(codeEl: HTMLElement): void {
	const doc = codeEl.ownerDocument;
	const last = lastMeaningfulNode(codeEl);
	if (!last) return;

	if (last.nodeName === 'BR') {
		last.parentNode?.insertBefore(doc.createTextNode(NBSP), last.nextSibling);
		return;
	}

	// 尾换行可能落在最后一个高亮 span 里
	if (last.nodeType === Node.ELEMENT_NODE) {
		const inner = lastMeaningfulNode(last);
		if (inner?.nodeName === 'BR') {
			inner.parentNode?.insertBefore(doc.createTextNode(NBSP), inner.nextSibling);
		}
	}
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
