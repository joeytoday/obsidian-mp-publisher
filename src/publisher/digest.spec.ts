import { describe, expect, it } from 'vitest';
import { getDigestError } from './digest';

describe('WeChat draft digest', () => {
    it('allows an empty digest', () => {
        expect(getDigestError('')).toBe('');
    });

    it.each(['汉', 'a', '🌱'])('accepts 120 characters and rejects 121 (%s)', char => {
        const digest = char.repeat(120);
        expect(getDigestError(digest)).toBe('');
        expect(getDigestError(digest + '字')).toContain('121');
    });
});
