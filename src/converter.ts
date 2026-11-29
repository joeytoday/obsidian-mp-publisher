import { App, MarkdownRenderer, Component, Notice, sanitizeHTMLToDom } from 'obsidian';
import { cleanObsidianUIElements } from './utils/html-cleaner';
import { preprocessMathFormula, waitForAsyncRender, convertMathToSVG as mathToSVG } from './utils/math-formula';
import { prerenderPseudoElements } from './utils/pseudo-element-renderer';
import type { ThemeManager } from './themeManager';
import { parseCssString, IMAGE_CAPTION_STYLE, inlineCSSWithJuice } from './utils/css-props';
import { processLinksToFootnotes } from './utils/footnotes';
import { convertCodeBlockLines, type CodeBlockMode } from './utils/code-blocks';
import { enforceWechatCodeBlockStyles, prepareWechatApiCodeBlocks } from './utils/wechat-code-style';
import { serializeChildNodes } from './utils/html-serialization';

export class MPConverter {
    private static app: App;

    static initialize(app: App) {
        this.app = app;
    }

    static formatContent(
        element: HTMLElement,
        options?: { showImageCaption?: boolean; convertLinksToFootnotes?: boolean },
    ): void {
        // 创建 section 容器
        const section = activeDocument.createElement('section');
        section.className = 'mp-content-section';
        // 移动原有内容到 section 中
        while (element.firstChild) {
            section.appendChild(element.firstChild);
        }
        element.appendChild(section);

        // 处理元素
        this.processElements(section, options);
    }

    private static processElements(
        container: HTMLElement | null,
        options?: { showImageCaption?: boolean; convertLinksToFootnotes?: boolean },
    ): void {
        if (!container) return;

        // 1. 在列表转换前统一处理原生脚注和外链脚注
        processLinksToFootnotes(container, {
            convertExternalLinks: options?.convertLinksToFootnotes,
        });

        // 2. 处理列表（核心逻辑）
        this.processLists(container);

        // 3. 处理代码块
        container.querySelectorAll('pre').forEach(pre => {
            // 过滤掉 frontmatter
            if (pre.classList.contains('frontmatter')) {
                pre.remove();
                return;
            }

            const codeEl = pre.querySelector('code');
            if (codeEl) {
                // 添加 macOS 风格的窗口按钮（行内元素 + inline style，保证公众号复制/发布后仍留在 <pre> 里）
                // 注意：微信会丢掉 <pre> 里空的 inline-block 色块 span，所以圆点改用 ● 文字 + color，
                // 不依赖 background-color / 空元素，也不依赖图床。
                const header = activeDocument.createElement('span');
                header.setCssProps(parseCssString('display: inline-block; width: 100%; margin-bottom: 0.8em; line-height: 12px; vertical-align: top;'));

                const dotColors = ['#ff5f56', '#ffbd2e', '#27c93f'];
                for (const color of dotColors) {
                    const dot = activeDocument.createElement('span');
                    dot.setCssProps(parseCssString(`display: inline-block; color: ${color}; font-family: sans-serif; font-size: 14px; line-height: 12px; margin-right: 6px; vertical-align: top;`));
                    dot.textContent = String.fromCharCode(0x2B24);
                    header.appendChild(dot);
                }

                pre.insertBefore(header, pre.firstChild);

                // 移除原有的复制按钮
                const copyButton = pre.querySelector('.copy-code-button');
                if (copyButton) {
                    copyButton.remove();
                }
            }
        });

        // 4. 处理 callout（Obsidian 的提示框）
        this.processCallouts(container);

        // 5. 处理图片
        container.querySelectorAll('span.internal-embed[alt][src]').forEach(el => {
            const originalSpan = el as HTMLElement;
            const src = originalSpan.getAttribute('src');
            const alt = originalSpan.getAttribute('alt');

            if (!src) return;

            try {
                const linktext = src.split('|')[0];
                const file = this.app.metadataCache.getFirstLinkpathDest(linktext, '');
                if (file) {
                    const absolutePath = this.app.vault.adapter.getResourcePath(file.path);
                    const newImg = activeDocument.createElement('img');
                    newImg.src = absolutePath;
                    if (alt) newImg.alt = alt;
                    originalSpan.parentNode?.replaceChild(newImg, originalSpan);
                }
            } catch (error) {
                console.error('图片处理失败:', error);
            }
        });

        // 6. 处理图片描述
        if (options?.showImageCaption) {
            this.processImageCaptions(container);
        }
    }

    private static processImageCaptions(container: HTMLElement): void {
        try {
            const extRegex = /\.(jpg|jpeg|png|gif|webp|svg|bmp|tiff?)$/i;

            container.querySelectorAll('img').forEach(img => {
                if (img.closest('pre')) return;

                let alt = img.getAttribute('alt');
                if (!alt || !alt.trim()) return;

                // 内部嵌入的 alt 是文件名，去掉扩展名
                alt = alt.replace(extRegex, '').trim();
                if (!alt) return;

                // 图片在 <p> 内时，描述插到 <p> 后面，避免 p 嵌套 p
                const parent = img.parentElement;
                const insertionTarget = (parent && parent.tagName === 'P' && parent.children.length === 1) ? parent : img;

                // 跳过已有描述（防止重复渲染时叠加）
                const nextSibling = insertionTarget.nextElementSibling;
                if (nextSibling && nextSibling.classList.contains('mp-image-caption')) return;

                // 使用 <p> 而非 <div>，微信公众号对 <p> 标签的样式支持更可靠
                const caption = activeDocument.createElement('p');
                caption.className = 'mp-image-caption';
                caption.setCssProps(parseCssString(IMAGE_CAPTION_STYLE));
                caption.textContent = alt;

                insertionTarget.parentNode?.insertBefore(caption, insertionTarget.nextSibling);
            });
        } catch (error) {
            console.error('[mp-publisher] 图片描述处理失败:', error);
        }
    }

    /**
     * 统一处理所有列表相关逻辑
     * 将列表转换为 section + p 结构，避免微信自动处理列表元素
     */
    private static processLists(container: HTMLElement): void {
        // 递归处理所有列表（从最内层开始）
        this.convertListsToSection(container);
    }

    /**
     * 将列表元素转换为纯 section 结构
     * 避免使用 ul/ol/li/p 等会被微信公众号自动处理的标签
     * 逐个处理列表，处理一个后重新查询 DOM，保证遍历顺序忠实于文档顺序
     */
    private static convertListsToSection(container: HTMLElement): void {
        let maxIterations = 100;
        while (container.querySelector('ul, ol') && maxIterations-- > 0) {
            const allLists = Array.from(container.querySelectorAll('ul, ol'));
            if (allLists.length === 0) break;

            for (const list of allLists) {
                const closestList = list.closest('ul, ol');
                if (!closestList || closestList === list) {
                    this.convertSingleList(list as HTMLElement, 0);
                    break;
                }
            }

            if (!container.querySelector('ul, ol')) break;
        }
        if (maxIterations <= 0) {
            console.warn('convertListsToSection: 达到最大迭代次数，可能存在未转换的列表');
        }
    }

    /**
     * 转换单个列表元素为纯 section 结构
     * 所有标签统一使用 section，不使用 p/ul/ol/li 等会被公众号还原的标签
     *
     * @param listElement 要转换的 ul/ol 元素
     * @param depth 当前嵌套层级（0 = 顶层列表）
     *
     * 核心设计：
     * - padding-left 在 mp-list-section 上，mp-list-item 无缩进
     * - 嵌套层 padding-left 固定 1.5em，每层间距一致
     * - 查找所有子列表（querySelectorAll），避免遗漏
     */
    private static convertSingleList(listElement: HTMLElement, depth: number): void {
        const isOrdered = listElement.tagName.toLowerCase() === 'ol';
        const listItems = Array.from(listElement.querySelectorAll(':scope > li'));

        const section = activeDocument.createElement('section');
        section.className = 'mp-list-section';
        section.setAttribute('data-list-type', isOrdered ? 'ordered' : 'unordered');
        section.setAttribute('data-depth', String(depth));

        // 顶层：上边距 + 1em 左间距；嵌套层：固定 1.5em 左间距
        section.setCssProps(depth === 0
            ? parseCssString('margin: 1em 0 0 0; padding: 0 0 0 1em;')
            : parseCssString('margin: 0; padding: 0 0 0 1.5em;'));

        let itemNumber = 1;
        for (const li of listItems) {
            const liElement = li as HTMLElement;

            // 查找所有直接子列表（不只是第一个）
            const childLists = Array.from(liElement.querySelectorAll(':scope > ul, :scope > ol'));
            // 先移除所有子列表，防止 innerHTML 重复包含
            childLists.forEach(child => child.remove());

            const itemSection = activeDocument.createElement('section');
            itemSection.className = 'mp-list-item';
            itemSection.setCssProps(parseCssString('display: block; margin: 0; line-height: 1.8;'));

            const marker = isOrdered ? `${itemNumber}. ` : '• ';
            const markerSection = activeDocument.createElement('section');
            markerSection.textContent = marker;
            markerSection.setCssProps(parseCssString('display: inline; margin-right: 0.25em; color: #888;'));
            itemSection.appendChild(markerSection);

            const contentSection = activeDocument.createElement('section');
            contentSection.setCssProps(parseCssString('display: inline;'));
            while (liElement.firstChild) {
                contentSection.appendChild(liElement.firstChild);
            }

            contentSection.querySelectorAll('p').forEach(pEl => {
                (pEl as HTMLElement).setCssProps({ display: 'inline', margin: '0', padding: '0' });
            });

            itemSection.appendChild(contentSection);
            section.appendChild(itemSection);

            // 按文档顺序处理所有子列表
            childLists.forEach(child => {
                const clone = child.cloneNode(true) as HTMLElement;
                section.appendChild(clone);
                this.convertSingleList(clone, depth + 1);
            });

            itemNumber++;
        }

        listElement.replaceWith(section);
    }

    /** Callout 类型到颜色的映射 */
    private static readonly CALLOUT_COLORS: Record<string, { bg: string; border: string; title: string; icon: string }> = {
        note:      { bg: '#e8f0fe', border: '#448aff', title: '#448aff', icon: '📝' },
        info:      { bg: '#e8f0fe', border: '#448aff', title: '#448aff', icon: 'ℹ️' },
        tip:       { bg: '#e6f7f2', border: '#00bfa5', title: '#00bfa5', icon: '💡' },
        hint:      { bg: '#e6f7f2', border: '#00bfa5', title: '#00bfa5', icon: '💡' },
        important: { bg: '#f3e8fd', border: '#7c4dff', title: '#7c4dff', icon: '🔥' },
        warning:   { bg: '#fff8e1', border: '#ff9100', title: '#ff9100', icon: '⚠️' },
        caution:   { bg: '#fff8e1', border: '#ff9100', title: '#ff9100', icon: '⚠️' },
        attention: { bg: '#fff8e1', border: '#ff9100', title: '#ff9100', icon: '⚠️' },
        danger:    { bg: '#ffeef0', border: '#ff1744', title: '#ff1744', icon: '⛔' },
        error:     { bg: '#ffeef0', border: '#ff1744', title: '#ff1744', icon: '❌' },
        bug:       { bg: '#ffeef0', border: '#ff1744', title: '#ff1744', icon: '🐛' },
        success:   { bg: '#e8f5e9', border: '#00c853', title: '#00c853', icon: '✅' },
        check:     { bg: '#e8f5e9', border: '#00c853', title: '#00c853', icon: '✅' },
        done:      { bg: '#e8f5e9', border: '#00c853', title: '#00c853', icon: '✅' },
        question:  { bg: '#fff8e1', border: '#ff9100', title: '#ff9100', icon: '❓' },
        help:      { bg: '#fff8e1', border: '#ff9100', title: '#ff9100', icon: '❓' },
        faq:       { bg: '#fff8e1', border: '#ff9100', title: '#ff9100', icon: '❓' },
        failure:   { bg: '#ffeef0', border: '#ff1744', title: '#ff1744', icon: '❌' },
        fail:      { bg: '#ffeef0', border: '#ff1744', title: '#ff1744', icon: '❌' },
        missing:   { bg: '#ffeef0', border: '#ff1744', title: '#ff1744', icon: '❌' },
        abstract:  { bg: '#e0f7fa', border: '#00b8d4', title: '#00b8d4', icon: '📋' },
        summary:   { bg: '#e0f7fa', border: '#00b8d4', title: '#00b8d4', icon: '📋' },
        tldr:      { bg: '#e0f7fa', border: '#00b8d4', title: '#00b8d4', icon: '📋' },
        example:   { bg: '#f3e8fd', border: '#7c4dff', title: '#7c4dff', icon: '📖' },
        todo:      { bg: '#e8f0fe', border: '#448aff', title: '#448aff', icon: '☑️' },
        quote:     { bg: '#f5f5f5', border: '#9e9e9e', title: '#757575', icon: '💬' },
        cite:      { bg: '#f5f5f5', border: '#9e9e9e', title: '#757575', icon: '💬' },
    };

    /** 处理 Obsidian callout 元素，转换为带内联样式的公众号兼容结构 */
    private static processCallouts(container: HTMLElement): void {
        container.querySelectorAll('.callout').forEach(calloutEl => {
            const callout = calloutEl as HTMLElement;
            const calloutType = (callout.getAttribute('data-callout') || 'note').toLowerCase();
            const colors = this.CALLOUT_COLORS[calloutType] || this.CALLOUT_COLORS['note'];

            // 获取标题文本
            const titleInner = callout.querySelector('.callout-title-inner');
            const titleText = titleInner?.textContent || calloutType.charAt(0).toUpperCase() + calloutType.slice(1);

            // 获取内容
            const contentEl = callout.querySelector('.callout-content');
            const contentHTML = contentEl?.innerHTML || '';

            // 构建新的内联样式 HTML 结构
            const newCallout = activeDocument.createElement('section');
            newCallout.className = `mp-callout mp-callout-${calloutType}`;
            newCallout.setAttribute('data-callout', calloutType);
            newCallout.setCssProps(parseCssString(`background: ${colors.bg}; border-radius: 6px; padding: 12px 16px; margin: 1em 0; box-sizing: border-box;`));

            // 标题行
            const titleRow = activeDocument.createElement('section');
            titleRow.className = 'mp-callout-title';
            titleRow.setCssProps(parseCssString(`display: flex; align-items: center; gap: 6px; margin-bottom: 8px; font-weight: bold; color: ${colors.title}; font-size: 1em; line-height: 1.5;`));

            const iconSection = activeDocument.createElement('section');
            iconSection.className = 'mp-callout-icon';
            iconSection.textContent = colors.icon;
            iconSection.setCssProps(parseCssString('display: inline; font-size: 1.1em;'));

            const titleSection = activeDocument.createElement('section');
            titleSection.className = 'mp-callout-title-text';
            titleSection.textContent = titleText;
            titleSection.setCssProps(parseCssString('display: inline;'));

            titleRow.appendChild(iconSection);
            titleRow.appendChild(titleSection);
            newCallout.appendChild(titleRow);

            // 内容区域
            if (contentHTML.trim()) {
                const contentDiv = activeDocument.createElement('section');
                contentDiv.className = 'mp-callout-content';
                contentDiv.setCssProps(parseCssString('color: #4a4a4a; font-size: 0.95em; line-height: 1.7;'));
                contentDiv.appendChild(sanitizeHTMLToDom(contentHTML));

                // 给内容中的 p 标签添加内联样式
                contentDiv.querySelectorAll('p').forEach(paragraph => {
                    paragraph.setCssProps(parseCssString('margin: 4px 0; padding: 0; line-height: 1.7;'));
                });

                newCallout.appendChild(contentDiv);
            }

            // 替换原始 callout 元素
            // Obsidian 的 callout 通常包裹在 blockquote 中
            const parentBlockquote = callout.closest('blockquote');
            if (parentBlockquote && parentBlockquote.parentNode) {
                parentBlockquote.parentNode.replaceChild(newCallout, parentBlockquote);
            } else if (callout.parentNode) {
                callout.parentNode.replaceChild(newCallout, callout);
            }
        });
    }
}

/**
 * 将代码高亮的 computed style 写入 inline style
 * Obsidian 的代码高亮颜色通过 CSS class 产生，不在主题 CSS 文件中，
 * juice 无法内联这些样式，需要在 DOM 挂载时读取 computed style 补全
 */
function applyCodeHighlightStyles(container: HTMLElement): void {
    container.querySelectorAll('pre code').forEach(codeEl => {
        const spans = codeEl.querySelectorAll('span');
        spans.forEach(span => {
            const computedColor = window.getComputedStyle(span).color;
            if (computedColor) {
                span.setCssProps({ color: computedColor });
            }
        });
    });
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

function isDarkBackground(color: string): boolean {
    const parts = color.match(/\d+(?:\.\d+)?/g);
    if (!parts || parts.length < 3) return false;
    const [r, g, b] = parts.slice(0, 3).map(Number);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance < 0.5;
}

function applyDarkSyntaxPalette(container: HTMLElement): void {
    container.querySelectorAll('pre code').forEach(codeEl => {
        const pre = codeEl.closest('pre') as HTMLElement | null;
        if (!pre) return;
        if (!isDarkBackground(window.getComputedStyle(pre).backgroundColor)) return;

        codeEl.querySelectorAll('span').forEach(span => {
            const color = Array.from(span.classList)
                .map(cls => DARK_SYNTAX_COLORS[cls])
                .find(Boolean);
            if (color) {
                span.setCssProps({ color });
            }
        });
    });
}
const VIDEO_EXT_REGEX = /\.(mp4|webm|ogg|ogv|mov|avi|mkv|m4v|flv|wmv)(\?|$)/i;

/**
 * 移除容器中的视频元素，返回被移除的视频文件名列表。
 * 微信公众号不支持通过 API 上传视频，需要在后台手动上传。
 *
 * 处理两种来源：
 * 1. Obsidian 内部嵌入 `![[xxx.mp4]]` → `<span class="internal-embed"><video>...</video></span>`
 * 2. Markdown 中的原生 HTML `<video>` 标签
 */
function stripVideoElements(container: HTMLElement): string[] {
    const videoNames: string[] = [];
    const removed: Element[] = [];

    // 1. Obsidian 内部嵌入的视频（必须在 formatContent 的图片处理之前移除，
    //    否则 internal-embed[alt][src] 会被当成图片处理，尝试上传视频文件导致卡住）
    container.querySelectorAll('span.internal-embed[src]').forEach(el => {
        const src = el.getAttribute('src') || '';
        const linktext = src.split('|')[0];
        if (VIDEO_EXT_REGEX.test(linktext) || el.querySelector('video')) {
            videoNames.push(linktext.split('/').pop() || linktext);
            removed.push(el);
        }
    });

    // 2. 原生 <video> 标签（Markdown 中直接写的 HTML）
    container.querySelectorAll('video').forEach(video => {
        const src = video.getAttribute('src') ||
            video.querySelector('source')?.getAttribute('src') || '';
        const name = src ? (src.split('/').pop()?.split('?')[0] || '视频') : '视频';
        if (!videoNames.includes(name)) {
            videoNames.push(name);
        }
        removed.push(video);
    });

    // 移除元素，并清理因此变空的父级 <p>（避免发布后出现空行）
    for (const el of removed) {
        const parent = el.parentElement;
        el.remove();
        if (parent && parent.tagName === 'P' && !parent.textContent?.trim() && !parent.querySelector('img')) {
            parent.remove();
        }
    }

    return videoNames;
}

/**
 * 将 Markdown 转换为带主题样式的 HTML（用于发布）
 * 使用 juice 将 CSS 内联到 HTML 元素的 style 属性中
 */
export async function markdownToHtml(
    app: App,
    markdown: string,
    sourcePath: string = '',
    themeManager?: ThemeManager,
    convertMathToSVG: boolean = false,
    showImageCaption: boolean = false,
    convertLinksToFootnotes: boolean = true,
    codeBlockMode: CodeBlockMode = 'inline',
): Promise<string> {
    const tempDiv = activeDocument.createElement('div');
    tempDiv.setCssProps({ position: 'fixed', left: '-9999px', top: '0', width: '1000px' });
    activeDocument.body.appendChild(tempDiv);

    const renderComponent = new Component();
    renderComponent.load();

    try {
        // 预处理 Markdown，转换 LaTeX 语法
        const processedMarkdown = preprocessMathFormula(markdown);

        // 使用 Obsidian 的 MarkdownRenderer 渲染
        await MarkdownRenderer.render(
            app,
            processedMarkdown,
            tempDiv,
            sourcePath,
            renderComponent,
        );

        // 等待异步渲染完成（MathJax、Mermaid 等）
        await waitForAsyncRender(tempDiv, 3000);

        // 将 Mermaid SVG 转为 PNG 图片（微信公众号对 SVG 支持有限）
        await convertMermaidSVGToImage(tempDiv);

        // 清理 Obsidian UI 元素
        cleanObsidianUIElements(tempDiv);

        // 移除视频元素（微信不支持 API 上传视频，需在后台手动上传）
        // 必须在 formatContent 之前，否则视频 internal-embed 会被当成图片处理
        const strippedVideos = stripVideoElements(tempDiv);
        if (strippedVideos.length > 0) {
            new Notice(`已跳过 ${strippedVideos.length} 个视频（${strippedVideos.join('、')}），视频需在公众号后台手动上传`, 8000);
        }

        // 格式化内容（创建 section 容器、处理代码块等）
        MPConverter.formatContent(tempDiv, {
            showImageCaption,
            convertLinksToFootnotes,
        });

        // ★ 获取主题 CSS（用于代码高亮 computed style、伪元素渲染和后续 juice 内联）
        const themeCSS = themeManager ? themeManager.getActiveThemeCSS() : '';

        // API 路径：先把主题 CSS 临时挂到容器上，让 applyCodeHighlightStyles 读到
        // 主题定义的高亮色。否则读到的是默认色，写成 inline style 后 juice 无法
        // 再用主题规则覆盖，发布后的代码块就会失去语法高亮。
        let themeStyleEl: HTMLStyleElement | null = null;
        if (codeBlockMode !== 'blocks' && themeCSS) {
            themeStyleEl = activeDocument.createElement('style');
            themeStyleEl.textContent = themeCSS;
            tempDiv.appendChild(themeStyleEl);
        }

        // 将代码高亮的 computed style 写入 inline style
        // Obsidian 的代码高亮颜色通过 CSS class 产生，不在主题 CSS 中，
        // juice 无法内联，需要在 DOM 还挂载时读取 computed style 补全
        applyCodeHighlightStyles(tempDiv);
        if (codeBlockMode !== 'blocks') {
            applyDarkSyntaxPalette(tempDiv);
        }
        themeStyleEl?.remove();

        // 复制走 inline 模式：保持 <pre><code> 单一行内流，换行→<br>，长行由 pre 横向滚动。
        // 发布走 api 模式：后续转成 section 外层滚动 + section 内层 nowrap 的结构。
        // blocks 是旧的逐行 section + padding-left，保留作兜底。
        convertCodeBlockLines(tempDiv, codeBlockMode);

        // ★ 将 CSS ::before / ::after 伪元素转为真实 <span> DOM 元素
        //   计数器由 computeCounters 手动追踪，不依赖浏览器 CSS 引擎
        //   返回已移除伪元素规则的 CSS，后续 juice 内联不会再产生无效的伪元素样式
        const cleanedCSS = prerenderPseudoElements(tempDiv, themeCSS);

        // 移除定位样式
        tempDiv.removeAttribute('style');

        // 序列化 HTML（伪元素已转为真实 DOM，可安全序列化）
        const cleanContainer = activeDocument.createElement('div');
        while (tempDiv.firstChild) {
            cleanContainer.appendChild(tempDiv.firstChild);
        }

        let htmlContent = serializeChildNodes(cleanContainer);
        htmlContent = htmlContent.replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');

        // 处理数学公式（使用在线 API 转为图片）
        if (convertMathToSVG && htmlContent.includes('mjx-')) {
            try {
                htmlContent = await mathToSVG(htmlContent, processedMarkdown);
            } catch (mathError) {
                console.error('数学公式处理失败:', mathError);
            }
        }

        // 使用 juice 将 CSS 内联到 HTML（使用已清理伪元素规则的 CSS）
        if (cleanedCSS) {
            htmlContent = await inlineCSSWithJuice(htmlContent, cleanedCSS);
        }

        // 复制路径：juice 之后强制补回代码块的滚动/不换行样式。
        // 发布路径：转成微信 API 认可的 section 外层滚动 + section 内层 nowrap 结构。
        if (codeBlockMode === 'inline') {
            htmlContent = enforceWechatCodeBlockStyles(htmlContent);
        } else if (codeBlockMode === 'api') {
            htmlContent = prepareWechatApiCodeBlocks(htmlContent);
        }

        // juice 的 cheerio 序列化可能丢失已有的 inline style，
        // 需要在 juice 处理后强制补回图片描述样式（与代码高亮补全同理）
        if (showImageCaption) {
            htmlContent = reapplyImageCaptionStyles(htmlContent);
        }

        return htmlContent;
    } finally {
        renderComponent.unload();
        if (tempDiv.parentNode) {
            activeDocument.body.removeChild(tempDiv);
        }
    }
}

/**
 * 将 Mermaid 渲染的 SVG 转为 PNG 图片
 * 微信公众号对 SVG 支持有限，需要转为 base64 PNG
 */
async function convertMermaidSVGToImage(container: HTMLElement): Promise<void> {
    const mermaidContainers = container.querySelectorAll('.mermaid, pre.mermaid, [class*="mermaid"]');
    if (mermaidContainers.length === 0) return;

    for (const mermaidEl of Array.from(mermaidContainers)) {
        const svgElement = mermaidEl.querySelector('svg');
        if (!svgElement) continue;

        try {
            const dataUrl = await svgToDataUrl(svgElement);
            if (!dataUrl) continue;

            const img = activeDocument.createElement('img');
            img.src = dataUrl;
            img.alt = 'mermaid diagram';
            img.setCssProps(parseCssString('display: block; max-width: 100%; margin: 1em auto; border-radius: 0;'));

            mermaidEl.parentNode?.replaceChild(img, mermaidEl);
        } catch (error) {
            console.error('[Mermaid] SVG 转图片失败:', error);
        }
    }
}

/**
 * 将 SVG 元素通过 Canvas 转为 base64 PNG data URL
 * 优先从 viewBox 获取尺寸，确保甘特图等宽图表正确渲染
 */
function svgToDataUrl(svgElement: SVGElement): Promise<string | null> {
    return new Promise((resolve) => {
        try {
            const svgEl = svgElement as SVGSVGElement;

            // 优先从 viewBox 获取尺寸（甘特图等通常只有 viewBox）
            let width = 0;
            let height = 0;

            const viewBox = svgEl.getAttribute('viewBox');
            if (viewBox) {
                const parts = viewBox.split(/[\s,]+/).map(Number);
                if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
                    width = parts[2];
                    height = parts[3];
                }
            }

            // 其次从 width/height 属性获取（排除百分比值）
            if (!width || !height) {
                const attrWidth = svgEl.getAttribute('width') || '';
                const attrHeight = svgEl.getAttribute('height') || '';
                if (attrWidth && !attrWidth.includes('%')) {
                    width = parseFloat(attrWidth) || width;
                }
                if (attrHeight && !attrHeight.includes('%')) {
                    height = parseFloat(attrHeight) || height;
                }
            }

            // 最后兜底
            if (!width) width = 800;
            if (!height) height = 600;

            const scale = 2;
            const canvas = activeDocument.createElement('canvas');
            canvas.width = width * scale;
            canvas.height = height * scale;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(null);
                return;
            }

            const clonedSvg = svgEl.cloneNode(true) as SVGSVGElement;
            clonedSvg.setAttribute('width', String(width));
            clonedSvg.setAttribute('height', String(height));
            // 确保 viewBox 存在，保持正确的宽高比
            if (!clonedSvg.getAttribute('viewBox')) {
                clonedSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);
            }

            const serializer = new XMLSerializer();
            const svgString = serializer.serializeToString(clonedSvg);
            const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(svgBlob);

            const img = new Image();
            img.onload = () => {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                URL.revokeObjectURL(url);
                resolve(canvas.toDataURL('image/png'));
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        } catch (svgError) {
            console.error('SVG 转 PNG 失败:', svgError);
            resolve(null);
        }
    });
}

/**
 * juice 的 cheerio 序列化可能丢失元素已有的 inline style，
 * 用 DOMParser 重新解析 HTML，强制为 .mp-image-caption 元素补回样式。
 * 与 applyCodeHighlightStyles 的策略相同：在 juice 之后补全。
 */
function reapplyImageCaptionStyles(html: string): string {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const captions = doc.querySelectorAll('.mp-image-caption');
    if (captions.length === 0) return html;

    captions.forEach(caption => {
        const el = caption as HTMLElement;
        el.setCssProps(parseCssString(IMAGE_CAPTION_STYLE));
    });

    const wrapper = doc.body.firstChild as Element;
    return wrapper.innerHTML;
}
