import { EMPTY, catchError, defer, exhaustMap, timer } from 'rxjs';

export function pollMetrics<T>(
  interval: number,
  fetchMetrics: () => Promise<T>,
  onError: (error: unknown) => void,
) {
  return timer(0, interval).pipe(
    exhaustMap(() =>
      defer(fetchMetrics).pipe(
        catchError((error) => {
          onError(error);
          return EMPTY;
        }),
      ),
    ),
  );
}
