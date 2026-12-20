import { parseCssString } from './css-props';
import { resolveCodeFontFamily } from './wechat-code-style';

/**
 * 行内 <code> 转 <span> 时的内联样式。
 *
 * <code> 标签自带浏览器的等宽字体，转成 <span> 后会丢失，
 * 导致 API 和复制路径的行内代码空格宽度不一致。
 * 这里显式补回等宽字体；主题若设置了 font-family 则优先保留。
 */
export function inlineCodeSpanStyle(style: string): Record<string, string> {
	const props = parseCssString(style);
	props['font-family'] = resolveCodeFontFamily(props['font-family']);
	return props;
}
