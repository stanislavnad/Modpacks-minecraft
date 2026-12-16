import { useCallback, useEffect, useState } from 'react';
import { getAuthToken } from '../utils/authStorage';

/**
 * Користувацький хук для отримання (GET) та відправки (POST/PUT/DELETE) даних через fetch
 */
export function useFetch(initialUrl = null, { immediate = true } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(initialUrl && immediate));
  const [error, setError] = useState(null);

  const request = useCallback(async (url, options = {}) => {
    const { updateData = true, silent = false, ...fetchOptions } = options;
    if (!silent) {
      setLoading(true);
      setError(null);
    }

    try {
      const token = getAuthToken();
      const response = await fetch(url, {
        credentials: 'include',
        ...fetchOptions,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(fetchOptions.headers || {}),
        },
      });

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          result?.message || `Помилка запиту (${response.status})`;
        throw new Error(message);
      }

      if (updateData) {
        setData(result);
      }
      return result;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Невідома помилка мережі';
      if (!silent) {
        setError(message);
      }
      throw err;
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  const get = useCallback(
    (url = initialUrl, options = {}) =>
      request(url, { ...options, method: 'GET' }),
    [initialUrl, request],
  );

  const post = useCallback(
    (url, body, options = {}) =>
      request(url, {
        updateData: false,
        ...options,
        method: 'POST',
        body: JSON.stringify(body),
      }),
    [request],
  );

  const put = useCallback(
    (url, body, options = {}) =>
      request(url, {
        updateData: false,
        ...options,
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    [request],
  );

  const remove = useCallback(
    (url, options = {}) =>
      request(url, {
        updateData: false,
        ...options,
        method: 'DELETE',
      }),
    [request],
  );

  useEffect(() => {
    if (!initialUrl || !immediate) return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        get(initialUrl).catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, [initialUrl, immediate, get]);

  return {
    data,
    setData,
    loading,
    error,
    setError,
    request,
    get,
    post,
    put,
    remove,
  };
}

export default useFetch;
