// Keep the cost of each redraw independent of how long the page has been open.
const maxSamples = 1000;

export function appendChartSample<T extends object>(
  history: (T & { timestamp: number })[],
  sample: T,
) {
  return [
    ...history.slice(1 - maxSamples),
    { ...sample, timestamp: Date.now() },
  ];
}
