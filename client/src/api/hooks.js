import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from './client';

// Loads data from the API and exposes loading / error / reload.
export function useFetch(url, params = {}, enabled = true) {
  const key = JSON.stringify(params);
  const [state, setState] = useState({ data: null, loading: enabled, error: null });

  const load = useCallback(async () => {
    if (!enabled) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await api.get(url, { params: JSON.parse(key) });
      setState({ data: res.data.data, loading: false, error: null });
    } catch (e) {
      setState({ data: null, loading: false, error: errMsg(e) });
    }
  }, [url, key, enabled]);

  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}
