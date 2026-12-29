/**
 * MediaPipe reports usage metrics (not video) to Google and offers no off switch.
 * This makes any request to another address go nowhere. The page's security policy
 * blocks the same thing; this also covers the worker, and hosts that send no headers.
 */
export function blockOutsideNetwork(): void {
  const isLocal = (url: string): boolean => {
    const target = new URL(url, self.location.href);
    return target.origin === self.location.origin || target.protocol === 'blob:' || target.protocol === 'data:';
  };

  const originalFetch = self.fetch.bind(self);
  self.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return isLocal(url)
      ? originalFetch(input, init)
      : Promise.reject(new TypeError('HoloCAD blocks requests to other servers.'));
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest, method: string, url: string | URL, async: boolean = true, user?: string | null, password?: string | null,
  ): void {
    // An empty local reply keeps the metrics code quiet instead of retrying.
    originalOpen.call(this, method, isLocal(String(url)) ? url : 'data:,', async, user, password);
  };
}
