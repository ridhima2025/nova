// Retain image data and structural markers while dropping APP metadata and comments.
export function prepareJpeg(input: Uint8Array) {
  const invalid = () => new Error('Choose a valid JPEG under 120 KB.');
  if (input.length < 8 || input.length > 120_000 || input[0] !== 255 || input[1] !== 216) throw invalid();
  const output: number[] = [255, 216];
  let offset = 2;
  let inScan = false;
  let hadScan = false;
  while (offset < input.length) {
    const start = offset++;
    if (input[start] !== 255 && inScan) { output.push(input[start]); continue; }
    if (input[start] !== 255) throw invalid();
    while (input[offset] === 255) offset++;
    const marker = input[offset++];
    if (inScan && (marker === 0 || (marker >= 208 && marker <= 215))) {
      for (let i = start; i < offset; i++) output.push(input[i]);
      continue;
    }
    inScan = false;
    if (marker === 217 && hadScan) {
      output.push(255, 217);
      return 'data:image/jpeg;base64,' + btoa(output.map(value => String.fromCharCode(value)).join(''));
    }
    if (!marker || marker === 216 || offset + 1 >= input.length) throw invalid();
    const length = input[offset] * 256 + input[offset + 1];
    if (length < 2 || offset + length > input.length) throw invalid();
    if (!(marker >= 224 && marker <= 239) && marker !== 254) {
      for (let i = start; i < offset + length; i++) output.push(input[i]);
    }
    offset += length;
    if (marker === 218) { inScan = true; hadScan = true; }
  }
  throw invalid();
}
