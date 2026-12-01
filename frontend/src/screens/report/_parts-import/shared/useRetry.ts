import { useSearchParams } from 'react-router';

/** Mock "retry": leaves the `?state=error` simulation by dropping the param (a real screen would refetch). */
export function useRetry(): () => void {
  const [, setSearch] = useSearchParams();
  return () =>
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('state');
        return next;
      },
      { replace: true },
    );
}
