function getApiBaseUrl() {
  const configured =
    globalThis.__BRIEFREADY_API_BASE_URL__ ||
    import.meta.env?.VITE_API_BASE_URL ||
    "http://localhost:3001";
  return String(configured).replace(/\/+$/, "");
}

export { getApiBaseUrl };
