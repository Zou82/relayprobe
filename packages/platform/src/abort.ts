export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw 'reason' in signal ? signal.reason : new DOMException('The operation was aborted.', 'AbortError');
  }
}
