import { beforeAll, describe, expect, it } from 'vitest';
import { convertCodeBlockLines } from './code-blocks';
import { inlineCodeSpanStyle } from './inline-code';
import { getPlainTextWithoutDecorations } from './plain-text';
import { applyWechatDarkSyntaxPalette, enforceWechatCodeBlockStyles, prepareWechatApiCodeBlocks } from './wechat-code-style';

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

	it('converts all spaces to NBSP for the copy path', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>  a = 1\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.textContent).toBe(`${N}${N}a${N}=${N}1`);
	});

	it('converts tabs to two NBSP', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>\tif (x) {\n\t\treturn x;\n}\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.textContent).toBe(`${N}${N}if${N}(x)${N}{${N}${N}${N}${N}return${N}x;}`);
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

	it('preserves an intentional trailing blank line with NBSP', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>line1\n\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(1);
		expect(code.textContent).toBe(`line1${N}`);
	});

	it('removes only the renderer trailing newline, keeping extra blank lines', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>line1\n\n\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(2);
		expect(code.textContent).toBe(`line1${N}`);
	});

	it('does not add NBSP when there is no trailing blank line', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>line1\n</code></pre>';

		convertCodeBlockLines(container);

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(0);
		expect(code.textContent).toBe('line1');
	});

	it('materializes whitespace in a plain pre', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre>first\n  second</pre>';

		convertCodeBlockLines(container);

		const pre = container.querySelector('pre') as HTMLElement;
		expect(pre.querySelectorAll('br')).toHaveLength(1);
		expect(pre.textContent).toBe(`first${N}${N}second`);
	});

	it('converts spaces after a highlight span to NBSP', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code><span class="hljs-keyword">const</span> a = 1;\n</code></pre>';

		convertCodeBlockLines(container);

		expect(container.querySelector('pre code')?.textContent)
			.toBe(`const${N}a${N}=${N}1;`);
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

	it('preserves trailing blank lines for the API path', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>line1\n\n</code></pre>';

		convertCodeBlockLines(container, 'api');

		const code = container.querySelector('pre code') as HTMLElement;
		expect(code.querySelectorAll('br')).toHaveLength(1);
		expect(code.textContent).toBe(`line1${N}`);
	});

	it('materializes whitespace in a plain pre for the API path', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre>first\n  second</pre>';

		convertCodeBlockLines(container, 'api');

		const pre = container.querySelector('pre') as HTMLElement;
		expect(pre.querySelectorAll('br')).toHaveLength(1);
		expect(pre.textContent).toBe(`first${N}${N}second`);
	});

	it('keeps a plain pre multi-line through the API transform', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre>first\n  second</pre>';

		convertCodeBlockLines(container, 'api');
		const out = prepareWechatApiCodeBlocks(container.innerHTML);

		expect(out).toContain('<pre');
		expect(out).toContain('first<br>&nbsp;&nbsp;second');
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

	it('falls back to a monospace code font when the theme sets none', () => {
		const html = '<pre style="background: #0d1117; padding: 16px;"><code>const a = 1;</code></pre>';

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).toMatch(/font-family:\s*(ui-monospace|"SF Mono"|monospace)/);
	});

	it('preserves an explicit theme code font', () => {
		const html = '<pre style="background: #0d1117; padding: 16px; font-family: &quot;Courier New&quot;, monospace;"><code>const a = 1;</code></pre>';

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).toContain('Courier New');
	});

	it('preserves a trailing blank line as br + nbsp', () => {
		const html = `<pre style="background: #0d1117; padding: 16px;"><code>line1<br>${N}</code></pre>`;

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).toContain('line1<br>&nbsp;');
	});

	it('does not add a second br when the mac header already has one', () => {
		const html = '<pre style="background: #0d1117; padding: 16px;"><span style="display: inline-block; width: 100%; line-height: 12px;">dots</span><br><code>line1</code></pre>';

		const out = prepareWechatApiCodeBlocks(html);
		const beforeCode = out.slice(0, out.indexOf('line1'));

		expect((beforeCode.match(/<br>/g) || []).length).toBe(1);
	});

	it('inherits the theme font-size and line-height instead of zeroing them', () => {
		const html = '<section class="mp-content-section" style="font-size: 16px; line-height: 24px;"><pre style="background: #0d1117; padding: 16px;"><code>line1</code></pre></section>';

		const out = prepareWechatApiCodeBlocks(html);
		const container = document.createElement('div');
		container.innerHTML = out;
		document.body.appendChild(container);
		const inner = container.querySelector('section[style*="nowrap"]') as HTMLElement | null;
		const computed = inner ? window.getComputedStyle(inner) : null;

		expect(out).not.toMatch(/font-size:\s*0(?:px)?\s*[;"]/);
		expect(out).not.toMatch(/line-height:\s*0(?:px)?\s*[;"]/);
		expect(computed?.fontSize).toBe('16px');
		expect(computed?.lineHeight).toBe('24px');
		container.remove();
	});

	it('leaves a plain pre without a code child unchanged', () => {
		const html = '<pre style="background: #f8f8f8;">first\n  second</pre>';

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).toContain('<pre');
		expect(out).toContain('first\n  second');
		expect(out).not.toContain('overflow-x');
	});

	it('only transforms pre elements with a direct code child', () => {
		const html = '<pre>first\n  second</pre><pre style="background: #0d1117;"><code>code</code></pre>';

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).toContain('<pre>first\n  second</pre>');
		expect(out).toContain('overflow-x: auto');
		expect(out).toContain('white-space: nowrap');
	});

	it('strips decoration markers from the API HTML', () => {
		const html = '<pre style="background: #0d1117; padding: 16px;"><span data-mp-decoration="code-header" style="display: inline-block; width: 100%;">dots</span><br data-mp-decoration="code-header-break"><code>line</code></pre>';

		const out = prepareWechatApiCodeBlocks(html);

		expect(out).not.toContain('data-mp-decoration');
		expect(out).not.toContain('width: 100%;">dots');
	});

	it.each(['', 'inherit'])('applies a relative pre font size once when code font size is "%s"', size => {
		const html = `<pre style="font-size: 0.9em; line-height: 150%"><code style="font-size: ${size}">line</code></pre>`;
		const container = document.createElement('div');
		container.innerHTML = prepareWechatApiCodeBlocks(html);

		const wrapper = container.querySelector('section');
		const inner = container.querySelector('section > section > section');
		expect(wrapper?.style.fontSize).toBe('0.9em');
		expect(wrapper?.style.lineHeight).toBe('150%');
		expect(inner?.style.fontSize).toBe('');
		expect(inner?.style.lineHeight).toBe('');
	});

	it('keeps a relative code font-size', () => {
		const html = '<section class="mp-content-section" style="font-size: 16px; line-height: 24px;"><pre style="background: #0d1117; padding: 16px; font-size: 14px;"><code style="font-size: 0.9em; line-height: 1.5;">line1</code></pre></section>';

		const out = prepareWechatApiCodeBlocks(html);
		const container = document.createElement('div');
		container.innerHTML = out;
		document.body.appendChild(container);
		const inner = container.querySelector('section[style*="nowrap"]') as HTMLElement | null;
		const computed = inner ? window.getComputedStyle(inner) : null;

		expect(out).toContain('font-size: 0.9em');
		expect(out).not.toMatch(/font-size:\s*0(?:px)?\s*[;"]/);
		// jsdom 不解析 em，只断言不是 0；Chrome 下应为 12.6px。
		expect(computed?.fontSize).not.toBe('0px');
		expect(computed?.fontSize).not.toBe('0');
		container.remove();
	});
});

describe('inlineCodeSpanStyle', () => {
	it('uses the same monospace fallback as copy when the theme specifies inherit', () => {
		const container = document.createElement('div');
		container.innerHTML = enforceWechatCodeBlockStyles('<p><code style="font-family: inherit">x</code></p>');
		const copyFont = container.querySelector('code')?.style.fontFamily;
		const span = document.createElement('span');
		span.setCssProps(inlineCodeSpanStyle('font-family: inherit'));
		expect(span.style.fontFamily).toBe(copyFont);
		expect(copyFont).toContain('monospace');
	});

	it('adds a monospace font when the inline code style has none', () => {
		const style = inlineCodeSpanStyle('color: red; padding: 2px 4px;');

		expect(style.color).toBe('red');
		expect(style['font-family']).toContain('ui-monospace');
	});

	it('keeps an explicit inline code font', () => {
		const style = inlineCodeSpanStyle('font-family: "Courier New", monospace;');

		expect(style['font-family']).toBe('"Courier New", monospace');
	});
});

describe('getPlainTextWithoutDecorations', () => {
	it('restores line breaks and spaces in plain pre without changing rich HTML or prose', () => {
		const container = document.createElement('div');
		container.innerHTML = '<p>A&nbsp;B</p><pre>first\n  second\n\nlast</pre>';
		convertCodeBlockLines(container);
		const before = container.innerHTML;
		expect(getPlainTextWithoutDecorations(container)).toBe(`A${N}Bfirst\n  second\n\nlast`);
		expect(container.innerHTML).toBe(before);
	});

	it('restores highlighted lines and removes the trailing blank-line placeholder', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code><span>first\n  second</span>\n\n</code></pre>';
		convertCodeBlockLines(container);
		expect(getPlainTextWithoutDecorations(container)).toBe('first\n  second\n');
	});

	it('keeps a space typed on the last code line', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><code>first\n \n</code></pre>';
		convertCodeBlockLines(container);
		expect(getPlainTextWithoutDecorations(container)).toBe('first\n ');
	});

	it('skips the mac header and its break in plain text', () => {
		const container = document.createElement('div');
		container.innerHTML = '<pre><span data-mp-decoration="code-header">⬤⬤⬤</span><br data-mp-decoration="code-header-break"><code>printf(1)</code></pre>';

		expect(getPlainTextWithoutDecorations(container)).toBe('printf(1)');
		expect(container.textContent).toContain('⬤⬤⬤');
	});

	it('keeps normal text unchanged', () => {
		const container = document.createElement('div');
		container.innerHTML = '<p>hello</p>';

		expect(getPlainTextWithoutDecorations(container)).toBe('hello');
	});
});

describe('applyWechatDarkSyntaxPalette', () => {
	it('maps token classes on a dark code background', () => {
		const html = '<section class="mp-content-section"><pre style="background: #0d1117"><code><span class="token keyword">const</span></code></pre></section>';

		const out = applyWechatDarkSyntaxPalette(html);

		expect(out).toMatch(/color:\s*(#ff7b72|rgb\(255,\s*123,\s*114\))/);
	});

	it('leaves a light code background unchanged', () => {
		const html = '<section class="mp-content-section"><pre style="background: #ffffff"><code><span class="token keyword">const</span></code></pre></section>';

		const out = applyWechatDarkSyntaxPalette(html);

		expect(out).not.toMatch(/#ff7b72|rgb\(255,\s*123,\s*114\)/);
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

	it('writes a monospace font when the theme sets none', () => {
		const html = '<pre style="white-space: pre-wrap"><code>const a = 1;</code></pre>';

		const out = enforceWechatCodeBlockStyles(html);

		expect(out).toMatch(/font-family:\s*(ui-monospace|monospace)/);
	});

	it('keeps an explicit theme font', () => {
		const html = '<pre style="font-family: &quot;Courier New&quot;, monospace;"><code>const a = 1;</code></pre>';

		const out = enforceWechatCodeBlockStyles(html);

		expect(out).toContain('Courier New');
	});

	it('adds a monospace font to inline code', () => {
		const html = '<p><code style="color: red;">inline</code></p>';

		const out = enforceWechatCodeBlockStyles(html);

		expect(out).toMatch(/font-family:\s*(ui-monospace|monospace)/);
		expect(out).toContain('color: red');
	});

	it('keeps an explicit inline code font', () => {
		const html = '<p><code style="font-family: &quot;Courier New&quot;, monospace;">inline</code></p>';

		const out = enforceWechatCodeBlockStyles(html);

		expect(out).toContain('Courier New');
	});
});
