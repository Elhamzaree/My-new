import { useAuth } from "@/contexts/AuthContext";
import { useCallback } from "react";

const API_BASE = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

export function useApi() {
  const { token } = useAuth();

  const apiFetch = useCallback(
    async <T = unknown>(path: string, options?: RequestInit): Promise<T> => {
      const { headers: optHeaders, ...restOptions } = options ?? {};
      const res = await fetch(`${API_BASE}${path}`, {
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(optHeaders ?? {}),
        },
        ...restOptions,
      });
      let json: any;
      try {
        json = await res.json();
      } catch {
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        return undefined as unknown as T;
      }
      if (!res.ok) throw new Error(json?.error || "Request failed");
      return json as T;
    },
    [token]
  );

  return { apiFetch };
}
