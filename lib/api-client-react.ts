let _baseUrl = "";
let _tokenGetter: (() => string | null) | null = null;

export function setBaseUrl(url: string) {
  _baseUrl = url;
}

export function setAuthTokenGetter(getter: () => string | null) {
  _tokenGetter = getter;
}

export function getBaseUrl() {
  return _baseUrl;
}

export function getAuthToken(): string | null {
  return _tokenGetter ? _tokenGetter() : null;
}
