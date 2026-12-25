import assert from "node:assert/strict";
import process from "node:process";
import { after, afterEach, before, test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { JSDOM } from "jsdom";
import { act, createElement as h } from "react";
import { createServer } from "vite";

let dom, vite, createRoot, router, Auth, Page, client, adapter, root, calls, fail;
const originals = new Map(), oldMode = process.env.VITE_DATA_MODE;

before(async () => {
  dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
  const w = dom.window;
  for (const [key, value] of Object.entries({ window: w, document: w.document, navigator: w.navigator, localStorage: w.localStorage, sessionStorage: w.sessionStorage, HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, Event: w.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  process.env.VITE_DATA_MODE = "api";
  createRoot = (await import("react-dom/client")).createRoot;
  vite = await createServer({ root: fileURLToPath(new URL("../../..", import.meta.url)), server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  router = await vite.ssrLoadModule("react-router-dom");
  Auth = (await vite.ssrLoadModule("/src/context/AuthContext.jsx")).default;
  Page = (await vite.ssrLoadModule("/src/pages/guest/ForgotPasswordPage.jsx")).default;
  client = (await vite.ssrLoadModule("/src/api/client.js")).default;
  adapter = client.defaults.adapter;
});
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; document.body.replaceChildren(); client.defaults.adapter = adapter; });
after(async () => {
  await vite.close(); dom.window.close();
  for (const [key, value] of originals) { if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; }
  if (oldMode === undefined) delete process.env.VITE_DATA_MODE; else process.env.VITE_DATA_MODE = oldMode;
});

async function open(user = null) {
  calls = []; fail = null;
  client.defaults.adapter = async config => {
    calls.push([config.url, JSON.parse(config.data), config.headers.Authorization ?? null]);
    if (fail) throw Object.assign(new Error("refused"), { config, response: { status: 400, data: { message: fail } } });
    return { data: "", status: 204, statusText: "", headers: {}, config };
  };
  const box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  const Where = () => { const l = router.useLocation(); return h("output", null, l.pathname + (l.state?.passwordReset ? " đã đổi" : "")); };
  await act(async () => root.render(h(Auth.Provider, { value: { user, isAuthenticated: Boolean(user), loading: false } },
    h(router.MemoryRouter, { initialEntries: ["/forgot-password"] }, h(router.Routes, null, h(router.Route, { path: "/forgot-password", element: h(Page) }), h(router.Route, { path: "*", element: h(Where) }))))));
  return box;
}
const type = (input, value) => act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, value); input.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
const submit = box => act(async () => { box.querySelector("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
const askForCode = async box => { await type(box.querySelector("[name=email]"), "khach@example.test"); await submit(box); };

test("a code is requested, then the new password is set and the customer returns to sign-in", async () => {
  const box = await open(); await askForCode(box);
  assert.deepEqual(calls, [["/auth/password/forgot", { email: "khach@example.test" }, null]]);
  assert.match(box.textContent, /Nếu khach@example\.test thuộc một tài khoản khách/);
  assert.match(box.textContent, /Gửi lại sau \d+s/);
  await type(box.querySelector(".code"), "12a3456"); await type(box.querySelector("[name=password]"), "Moi!matkhau2026"); await submit(box);
  assert.deepEqual(calls[1], ["/auth/password/reset", { email: "khach@example.test", code: "123456", password: "Moi!matkhau2026" }, null]);
  assert.equal(box.textContent, "/login đã đổi");
});

test("a weak password is refused before the server is asked, and a server refusal is shown", async () => {
  const box = await open(); await askForCode(box);
  await type(box.querySelector(".code"), "123456"); await type(box.querySelector("[name=password]"), "matkhauyeu"); await submit(box);
  assert.equal(calls.length, 1); assert.match(box.querySelector("[role=alert]").textContent, /chữ hoa/);
  fail = "Mã không đúng hoặc đã hết hạn."; await type(box.querySelector("[name=password]"), "Moi!matkhau2026"); await submit(box);
  assert.match(box.querySelector("[role=alert]").textContent, /Mã không đúng/);
  assert.equal(box.querySelector(".code").value, "123456", "the form stays for another try");
});

test("a failed request keeps the email step, and a signed-in person is sent home", async () => {
  let box = await open(); fail = "Quá nhiều yêu cầu."; await askForCode(box);
  assert.match(box.querySelector("[role=alert]").textContent, /Quá nhiều yêu cầu/); assert.ok(box.querySelector("[name=email]"));
  await act(async () => root.unmount());
  box = await open({ id: "u", role: "USER", emailVerified: true }); assert.doesNotMatch(box.textContent, /forgot/); assert.equal(calls.length, 0);
});
