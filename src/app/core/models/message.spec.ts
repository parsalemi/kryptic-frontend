import {
  decodeMessage,
  encodeMediaMessage,
  MediaMetadata,
  mediaPreviewText,
} from './message';

const media: MediaMetadata = {
  id: '4af29cce-931e-4b81-9a19-3c5a4d9cd6fc',
  type: 'image',
  mime: 'image/png',
  name: 'holiday.png',
  size: 4096,
  key: 'c2VjcmV0LWtleQ==',
  iv: 'c2VjcmV0LWl2',
};

describe('decodeMessage', () => {
  it('leaves plain text unchanged', () => {
    expect(decodeMessage('hello there')).toEqual({ text: 'hello there' });
  });

  it('round-trips a media envelope', () => {
    const decoded = decodeMessage(encodeMediaMessage('look', media));
    expect(decoded.text).toBe('look');
    expect(decoded.media).toEqual(media);
  });

  it('supports a media envelope without a caption', () => {
    const decoded = decodeMessage(encodeMediaMessage('', media));
    expect(decoded.text).toBe('');
    expect(decoded.media?.type).toBe('image');
  });

  it('falls back to text for non-envelope JSON', () => {
    expect(decodeMessage('{"hello":1}')).toEqual({ text: '{"hello":1}' });
  });

  it('falls back to text for malformed JSON', () => {
    expect(decodeMessage('{not json')).toEqual({ text: '{not json' });
  });

  it('drops media metadata that fails validation', () => {
    const broken = JSON.stringify({
      v: 2,
      text: 'hi',
      media: { ...media, key: '' },
    });
    expect(decodeMessage(broken)).toEqual({ text: 'hi' });
  });
});

describe('mediaPreviewText', () => {
  it('labels images by caption', () => {
    expect(mediaPreviewText('look at this', 'image')).toBe('📷 look at this');
  });

  it('falls back to a type label without text', () => {
    expect(mediaPreviewText('   ', 'video')).toBe('🎬 Video');
  });

  it('labels audio', () => {
    expect(mediaPreviewText('', 'audio')).toBe('🎤 Audio');
  });

  it('truncates long plain-text previews', () => {
    const preview = mediaPreviewText('a'.repeat(50));
    expect(preview).toHaveLength(41);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('uses a generic preview for empty text', () => {
    expect(mediaPreviewText('')).toBe('Encrypted message');
  });
});
