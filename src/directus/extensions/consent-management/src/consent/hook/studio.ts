// Served as a same-origin external script under Studio's existing CSP. Keep
// this function self-contained: it runs before the Directus application bundle.
export function studioGate() {
  const base = new URL(
    "../",
    document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : document.baseURI,
  );
  const review = new URL("consent/review", base);
  const studio = new URL("admin/", base);
  const login = new URL("login", studio);
  const allowedDestination = (value: string | null) =>
    value && /^\/(?:content|insights|users|files|settings|role-invitations)(?:\/[\w+-]+)*$/.test(value)
      ? value
      : "/content";
  if (location.pathname === review.pathname) {
    const form = document.querySelector("form");
    const error = document.querySelector<HTMLElement>("[role=alert]")!;
    const fail = () => {
      error.hidden = false;
      error.focus();
    };
    const exit = document.querySelector<HTMLButtonElement>("#sign-out")!;
    exit.onclick = async () => {
      try {
        const response = await fetch(new URL("auth/logout", base), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "session" }),
        });
        if (response.ok || response.status === 401) location.replace(login);
        else fail();
      } catch {
        fail();
      }
    };
    const destination = new URL(allowedDestination(location.hash.slice(1)).slice(1), studio);
    if (!form) {
      if (document.body.dataset.complete) location.replace(destination);
      return;
    }
    const button = form.querySelector("button")!;
    const inputs = Array.from(form.querySelectorAll("input"));
    const ready = () => inputs.length > 0 && inputs.every((input) => input.checked);
    form.onchange = () => {
      button.disabled = !ready();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (button.disabled || !ready()) return;
      button.disabled = true;
      inputs.forEach((input) => {
        input.disabled = true;
      });
      try {
        const body = Object.fromEntries(
          inputs.map((input) => [input.name, { id: input.value, hash: input.dataset.hash }]),
        );
        const response = await fetch(new URL("consent/accept", base), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: form.dataset.account, ...body }),
        });
        if (response.ok) {
          location.replace(destination);
          return;
        }
        if (response.status === 409) {
          review.search = "?changed=1";
          review.hash = location.hash;
          location.replace(review);
          return;
        }
        if (response.status === 401) {
          location.replace(login);
          return;
        }
        fail();
      } catch {
        fail();
      }
      inputs.forEach((input) => {
        input.disabled = false;
      });
      button.disabled = !ready();
    };
    return;
  }

  // Auth uses fetch, collection navigation uses XHR in Directus 11.17.4.
  // Never read credentials or application response bodies. Only our API can
  // request a redirect, and only to the standalone agreement page.
  let leaving = false;
  function lock() {
    if (leaving) return;
    leaving = true;
    document.documentElement.hidden = true;
    const path =
      location.pathname === login.pathname
        ? new URL(location.href).searchParams.get("redirect")
        : location.pathname.slice(studio.pathname.length - 1);
    review.hash = allowedDestination(path);
    location.replace(review);
  }
  const request = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const response = await request(...args);
    if (!response.url.startsWith(base.href)) return response;
    const path = response.url.slice(base.href.length).split("?")[0];
    if (response.ok && (path === "auth/login" || path === "auth/refresh")) {
      const check = await request(new URL("consent/status", base), { method: "HEAD", cache: "no-store" });
      if (check.headers.has("X-SLK-Agreement")) {
        lock();
        // Keep Studio from hydrating while the review document takes over.
        return new Promise<never>(() => {});
      }
    }
    if (response.headers.has("X-SLK-Agreement")) lock();
    return response;
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    this.addEventListener(
      "load",
      () => {
        if (this.responseURL.startsWith(base.href) && this.getResponseHeader("X-SLK-Agreement")) lock();
      },
      { once: true },
    );
    send.call(this, body);
  };
}
