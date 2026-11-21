export function* readSseData(body: string): Generator<string> {
  let data: string[] = [];
  for (const line of body.replace(/^\uFEFF/u, '').split(/\r\n|\r|\n/u)) {
    if (!line) {
      if (data.length) yield data.join('\n');
      data = [];
    } else if (line === 'data' || line.startsWith('data:')) {
      data.push(line.slice(5).replace(/^ /u, ''));
    }
  }
}
