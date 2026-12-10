import {encodeGBAString} from './charmap';

it('rejects unsupported characters and overflowing GBA text rather than corrupting adjacent Pokemon fields', () => {
  expect(() => encodeGBAString('ABCDEFGHIJK', 10)).toThrow('does not fit');
  expect(() => encodeGBAString('\u{1F600}', 10)).toThrow('Unsupported GBA character');
});
