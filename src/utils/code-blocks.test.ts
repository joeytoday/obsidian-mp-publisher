import { beforeAll, describe, expect, it } from 'vitest';
import { convertCodeBlockLines } from './code-blocks';
import { enforceWechatCodeBlockStyles, prepareWechatApiCodeBlocks } from './wechat-code-style';

const N = String.fromCharCode(0x00A0);

beforeAll(() => {
	HTMLElement.prototype.setCssProps = function (props: Record<string, string>): void {
		Object.entries(props).forEach(([property, value]) => {
			this.style.setProperty(property, value);
		});
	};
	HTMLElement.prototype.empty = function (): void {
		this.replaceChildren();
	};
});

describe('convertCodeBlockLines (inline)', () => {
	it('keeps one inline text flow instead of splitting lines into block sections', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>first\nsecond\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('section')).toHaveLength(0);
		expect(code.innerHTML).toBe('first<br>second');
	});

	it('converts only leading spaces to NBSP, keeping interior spaces', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>  a = 1\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.textContent).toBe(`${N}${N}a = 1`);
	});

	it('converts tabs to two NBSP', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>\tif (x) {\n\t\treturn x;\n}\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.textContent).toBe(`${N}${N}if (x) {${N}${N}${N}${N}return x;}`);
		expect(code.querySelectorAll('br')).toHaveLength(2);
	});

	it('preserves interior blank lines as consecutive br', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>first\n\n  third\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(2);
		expect(code.textContent).toBe(`first${N}${N}third`);
	});

	it('does not create an extra line for the renderer trailing newline', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>first\nsecond\n</code></pre>';

		convertCodeBlockLines(container);

		expect(container.querySelectorAll('pre code br')).toHaveLength(1);
	});

	it('does not turn interior spaces after a highlight span into NBSP', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code><span class="hljs-keyword">const</span> a = 1;\n</code></pre>';

		convertCodeBlockLines(container);

		expect(container.querySelector('pre code')?.innerHTML)
			.toBe('<span class="hljs-keyword">const</span> a = 1;');
	});

	it('trims a trailing br even inside the last highlight span', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code><span class="hljs-comment">last\n</span></code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(0);
		expect(code.querySelector('.hljs-comment')?.textContent).toBe('last');
	});

	it('produces a single inline flow with forced scroll styles', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>const a = 1;\n  return a;\n</code></pre>';

		convertCodeBlockLines(container);
		const html = enforceWechatCodeBlockStyles(container.innerHTML);

		expect(html).not.toContain('<section');
		expect(html).toContain('<br>');
		expect(html).toContain('white-space: pre');
		expect(html).toContain('overflow-x: auto');
		expect(html).toContain('min-width: max-content');
	});
});

describe('convertCodeBlockLines (api, publish path)', () => {
	it('converts all spaces to NBSP and newlines to br', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>a b\n  c d\n</code></pre>';

		convertCodeBlockLines(container, 'api');

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(1);
		expect(code.textContent).toBe(`a${N}b${N}${N}c${N}d`);
	});
});

describe('prepareWechatApiCodeBlocks', () => {
	it('turns pre/code into a scrolling section plus a nowrap inner section', () => {
		const html =
			'<pre style="background: rgb(13, 17, 23); border: 1px solid rgb(48, 54, 61); border-radius: 6px; padding: 16px; margin: 1.2em 0; font-family: monospace; font-size: 13px; line-height: 1.5; color: rgb(201, 209, 217);">'
			+ '<span style="display: inline-block; width: 100%; line-height: 12px;">'
			+ `<span style="color: rgb(255, 95, 86); font-size: 14px;">${String.fromCharCode(0x2B24)}</span>`
			+ '</span>'
			+ '<code style="display: block; color: rgb(201, 209, 217); font-family: inherit; font-size: inherit; line-height: inherit;">'
			+ `a${N}b<br>c${N}d`
			+ '</code></pre>';

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).not.toContain('<pre');
		expect(out).not.toContain('<code');
		expect(out).toContain('overflow-x: auto');
		expect(out).toContain('white-space: nowrap');
		expect(out).toContain('width: max-content');
		expect(out).toContain('min-width: 100%');
		expect(out).toContain('&nbsp;');
		expect(out).toContain('<br>');
		expect(out).toContain('background: rgb(13, 17, 23)');
		expect(out).toContain('color: rgb(201, 209, 217)');
		// margin 换成 wrapper padding：1.2em 的一半 = 0.6em
		expect(out).toContain('padding: 0.6em 0px');
	});
});

describe('convertCodeBlockLines (blocks, publish path)', () => {
	it('keeps the legacy per-line sections with padding-left', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>a\n  b\n</code></pre>';

		convertCodeBlockLines(container, 'blocks');

		const sections = Array.from(container.querySelectorAll('pre code > section'));
		expect(sections).toHaveLength(2);
		expect((sections[1] as HTMLElement).style.paddingLeft).toBe('1em');
		expect(sections[1].textContent).toBe('b');
	});
});

describe('enforceWechatCodeBlockStyles', () => {
	it('forces scroll/no-wrap styles onto pre and its code, and encodes NBSP', () => {
		const html = `<pre style="white-space: pre-wrap"><code>a${N}b</code></pre>`;

		const out = enforceWechatCodeBlockStyles(html);

		expect(out).toContain('overflow-x: auto');
		expect(out).toContain('white-space: pre');
		expect(out).toContain('min-width: max-content');
		expect(out).toContain('display: block');
		expect(out).toContain('&nbsp;');
	});

	it('does not turn inline code in paragraphs into block boxes', () => {
		const html = '<p><code>inline</code></p>';

		const out = enforceWechatCodeBlockStyles(html);

		expect(out).not.toContain('display: block');
		expect(out).not.toContain('overflow-x');
	});
});
