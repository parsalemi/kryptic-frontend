import {
  ALLOWED_ATTACHMENT_EXTENSIONS,
  resolveMediaType,
  resolveMimeType,
  SAFE_FILE_ACCEPT,
} from './media.service';

function fakeFile(name: string, type = ''): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

describe('safe chat attachment types', () => {
  it('uses dedicated types for media and generic file for safe documents', () => {
    expect(resolveMediaType(fakeFile('photo.png', 'image/png'))).toBe('image');
    expect(resolveMediaType(fakeFile('clip.mp4', 'video/mp4'))).toBe('video');
    expect(resolveMediaType(fakeFile('voice.mp3', 'audio/mpeg'))).toBe('audio');
    expect(resolveMediaType(fakeFile('report.pdf', 'application/pdf'))).toBe('file');
    expect(resolveMediaType(fakeFile('notes.txt', 'text/plain'))).toBe('file');
    expect(
      resolveMediaType(fakeFile('sheet.xlsx', 'application/vnd.ms-excel')),
    ).toBe('file');
    expect(resolveMediaType(fakeFile('backup.zip', 'application/zip'))).toBe('file');
  });

  it('falls back to safe MIME types when the file has no extension', () => {
    expect(resolveMediaType(fakeFile('photo', 'image/png'))).toBe('image');
    expect(resolveMediaType(fakeFile('document', 'application/pdf'))).toBe('file');
  });

  it('rejects executable, script and unknown file formats', () => {
    expect(resolveMediaType(fakeFile('setup.exe', 'application/octet-stream'))).toBeNull();
    expect(resolveMediaType(fakeFile('run.bat', 'text/plain'))).toBeNull();
    expect(resolveMediaType(fakeFile('page.html', 'text/html'))).toBeNull();
    expect(resolveMediaType(fakeFile('script.js', 'text/javascript'))).toBeNull();
    expect(resolveMediaType(fakeFile('mystery.xyz', 'application/octet-stream'))).toBeNull();
    expect(resolveMediaType(fakeFile('random', ''))).toBeNull();
  });

  it('exposes only safe extensions in the picker accept list', () => {
    expect(SAFE_FILE_ACCEPT).toContain('.pdf');
    expect(SAFE_FILE_ACCEPT).toContain('.txt');
    expect(SAFE_FILE_ACCEPT).toContain('.png');
    expect(SAFE_FILE_ACCEPT).not.toContain('.exe');
    expect(SAFE_FILE_ACCEPT).not.toContain('.html');
    expect(ALLOWED_ATTACHMENT_EXTENSIONS).toContain('docx');
  });

  it('resolves sanitized MIME types for encrypted metadata', () => {
    expect(resolveMimeType(fakeFile('report.pdf', ''), 'file')).toBe('application/pdf');
    expect(resolveMimeType(fakeFile('notes.txt', ''), 'file')).toBe('text/plain');
    expect(resolveMimeType(fakeFile('photo.png', 'image/png'), 'image')).toBe('image/png');
    expect(resolveMimeType(fakeFile('mystery', ''), 'file')).toBe(
      'application/octet-stream',
    );
  });
});
