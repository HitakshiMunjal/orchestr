import axios from "axios";

export const TOKEN_KEY = "orchestrr_token";
export const USER_KEY = "orchestrr_user";

const baseURL = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");
const api = axios.create({ baseURL });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || "";
    // Expired/invalid session anywhere except the auth endpoints -> back to login
    if (error.response?.status === 401 && !url.startsWith("/auth/")) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      if (window.location.pathname !== "/login") window.location.assign("/login");
    }
    return Promise.reject(error);
  }
);

export function errMsg(err) {
  const apiErr = err?.response?.data?.error;
  if (typeof apiErr === "string" && apiErr.trim()) return apiErr;
  if (apiErr && typeof apiErr === "object" && typeof apiErr.message === "string") {
    return apiErr.message;
  }
  return err?.message || "Something went wrong";
}

export default api;
