import { gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';

import logtail, { StreamType } from './logtail';

afterEach(() => vi.useRealTimers());

it('follows the replacement file when a server ignores byte ranges', async () => {
  vi.useFakeTimers();
  let content = 'old log line one\nold log line two\n';
  const get = vi.fn(async () => ({
    status: 200,
    headers: new Headers(),
    data: content,
  }));
  const events: any[] = [];
  const subscription = logtail(get, 100).subscribe((event) =>
    events.push(event),
  );
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(events[0].addendum).toBe(content);
    content = 'new log\n';
    await vi.advanceTimersByTimeAsync(200);
    content += 'next\n';
    await vi.advanceTimersByTimeAsync(100);
    expect(events.map((event) => event.type)).toEqual([
      StreamType.Data,
      StreamType.Reset,
      StreamType.Data,
      StreamType.Data,
    ]);
    expect(events.slice(2).map((event) => event.addendum)).toEqual([
      'new log\n',
      'next\n',
    ]);
  } finally {
    subscription.unsubscribe();
  }
});

it('follows decoded bytes when a proxy compresses a full response', async () => {
  vi.useFakeTimers();
  const line = '订单已完成\n';
  let content = line.repeat(100);
  const get = vi.fn(async () => ({
    status: 200,
    data: content,
    headers: new Headers({
      'content-encoding': 'gzip',
      'content-length': String(gzipSync(content).length),
    }),
  }));
  const events: Array<{ addendum?: string; totalBytes?: number }> = [];
  const subscription = logtail(get, 100).subscribe((event) =>
    events.push(event),
  );
  try {
    await vi.advanceTimersByTimeAsync(0);
    content += line;
    await vi.advanceTimersByTimeAsync(100);
    expect(events.map((event) => event.addendum)).toEqual([
      line.repeat(100),
      line,
    ]);
    expect(events[1].totalBytes).toBe(new TextEncoder().encode(content).length);
  } finally {
    subscription.unsubscribe();
  }
});
