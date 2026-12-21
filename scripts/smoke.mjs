// The test owns the process, credentials and SQLite files. No real service is contacted.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, access, writeFile } from "node:fs/promises";
import { randomBytes, generateKeyPairSync, sign } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const data = await mkdtemp(path.join(tmpdir(), "error-hub-smoke-"));
const secret = randomBytes(18).toString("hex");
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const keyFile = path.join(data, "synthetic-public.pem");
await writeFile(keyFile, publicKey.export({ type: "spki", format: "pem" }));
const exe = fileURLToPath(new URL("../../error-hub-server/bin/error-hub", import.meta.url));
const server = spawn(exe, [], {
  env: {
    ...process.env,
    ERROR_HUB_SSO_ISSUER: "https://identity.invalid",
    ERROR_HUB_SSO_AUDIENCE: "error-hub",
    ERROR_HUB_SSO_PUBLIC_KEY: keyFile,
    ADDR: "127.0.0.1:0",
    DATA_DIR: data,
    INITIAL_ADMIN_PASSWORD: secret,
    ERROR_MAPS_DIR: "",
    COOKIE_SECURE: "false",
    TRUSTED_PROXIES: "",
  },
});
let browser, page;
const capture = async (name) => {
  if (!process.env.UI_SCREENSHOT_DIR) return;
  await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(process.env.UI_SCREENSHOT_DIR, name + ".png"),
    fullPage: false,
    animations: "disabled",
  });
};
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Service startup timed out")),
      10000,
    );
    server.on("error", reject);
    server.on("exit", () => {
      clearTimeout(timer);
      reject(Error("Service failed to start"));
    });
    server.stderr.on("data", (buf) => {
      const port = String(buf).match(/listening at 127.0.0.1:(\d+)/);
      if (port) {
        clearTimeout(timer);
        resolve("http://127.0.0.1:" + port[1]);
      }
    });
  });
  let executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (!executablePath && process.platform === "darwin") {
    const chrome =
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    try {
      await access(chrome);
      executablePath = chrome;
    } catch {}
  }
  browser = await chromium.launch({ headless: true, executablePath });
  page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1366, height: 860 },
  });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text());
  });
  page.on("dialog", (d) => d.accept());
  const button = (name) => page.getByRole("button", { name, exact: true });
  const api = page.request;
  const login = async (username, pw) => {
    await page.locator("input[name=username]").fill(username);
    await page.locator("input[name=password]").fill(pw);
    await button("登录").click();
    await button("异常问题").waitFor();
  };
  const checkOverflow = async () =>
    assert.equal(
      await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            "html, .workspace, .list-panel, .dialog-content",
          ),
        ).some((el) => el.scrollWidth > el.clientWidth + 1),
      ),
      false,
    );
  await page.goto(url);
  await button("登录").waitFor();
  await capture("login");
  await button("偏好设置").click();
  await button("跟随系统").click();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator('html[data-theme="dark"]').waitFor();
  await page.emulateMedia({ colorScheme: "light" });
  await page.locator('html[data-theme="light"]').waitFor();
  await page.keyboard.press("Escape");
  await login("admin", secret);
  await button("新建项目").waitFor();
  await capture("start");
  await button("新建项目").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("[name=name]").fill("Desktop");
  await dialog.locator("[name=brand]").fill("zenmind");

  await button("创建项目").click();
  await dialog.getByText("上报地址", { exact: true }).waitFor();
  const [p] = await (await api.get(url + "/admin/projects")).json();
  assert.equal(p.kind, "client");
  const sample = {
    eventId: "1".repeat(32),
    deviceId: "a".repeat(32),
    occurredAt: Date.now() - 5000,
    brand: "zenmind",
    version: "1.2.3",
    buildId: "unknown",
    os: "darwin",
    arch: "arm64",
    process: "main",
    module: "updates",
    action: "verify-package",
    code: "UPDATE_CHECKSUM_MISMATCH",
    severity: "error",
    errorType: "Error",
    frames: [{ file: "dist-electron/main/index.js", line: 1, column: 238 }],
    breadcrumbs: ["check-update", "verify-package"],
  };
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const content =
    encode({ alg: "RS256", typ: "at+jwt" }) +
    "." +
    encode({
      iss: "https://identity.invalid",
      sub: "synthetic-account",
      aud: "error-hub",
      name: "Example Test",
      scope: "errors:write",
      project_id: p.id,
      exp: now + 600,
      iat: now,
    });
  const access =
    content +
    "." +
    sign("sha256", Buffer.from(content), privateKey).toString("base64url");
  const send = async (data, authenticated = false) => {
    const {
      eventId,
      occurredAt,
      brand,
      version,
      buildId,
      arch,
      os,
      process,
      module,
      action,
      code,
      severity,
      errorType,
      frames,
      breadcrumbs,
    } = data;
    const r = await fetch(url + "/api/v1/events", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Project-ID": p.id,
        "X-Device-ID": data.deviceId,
        ...(authenticated ? { Authorization: "Bearer " + access } : {}),
      },
      body: JSON.stringify({
        requireAuth: authenticated,
        eventId,
        occurredAt,
        app: { brand, version, buildId },
        runtime: { host: "desktop", arch, os, process },
        error: { module, action, code, severity, type: errorType, frames },
        breadcrumbs,
      }),
    });
    assert.equal(r.status, 204);
  };
  await send(sample, true);
  await send(sample, true);
  for (let i = 1; i <= 13; i++) {
    await send({
      ...sample,
      eventId: i.toString(16).padStart(32, "0"),
      deviceId: (i % 5).toString(16).padStart(32, "0"),
      code: ["OPERATION_FAILED", "UPDATE_CHECKSUM_MISMATCH", "TIMEOUT"][i % 3],
      occurredAt: Date.now() - i * 86400000,
      severity: i % 4 === 0 ? "fatal" : "error",
    });
  }
  await button("查看异常").click();
  await page.getByText("UPDATE_CHECKSUM_MISMATCH", { exact: true }).waitFor();
  await checkOverflow();
  assert.equal(await page.locator(".metric strong").first().innerText(), "14");
  await page.getByLabel("全部上报身份").selectOption("authenticated");
  await page.waitForFunction(
    () => document.querySelector(".metric strong")?.innerText === "1",
  );
  await button("查看详情").click();
  await dialog.locator(".impact-row").getByText("Example Test").click();
  await page
    .locator(".chip")
    .getByText(/Example Test/)
    .or(page.locator(".chip").filter({ hasText: "Example Test" }))
    .first()
    .waitFor();
  await button("重置").click();
  await page.waitForFunction(
    () => document.querySelector(".metric strong")?.innerText === "14",
  );
  await button("更多筛选").click();
  await page.getByLabel("搜索账号").fill("synthetic-account");
  await page.locator(".account-matches button").click();
  await page.waitForFunction(
    () => document.querySelector(".metric strong")?.innerText === "1",
  );
  await button("重置").click();
  await button("更多筛选").click();
  await page.waitForFunction(
    () => document.querySelector(".metric strong")?.innerText === "14",
  );
  await capture("issues");
  // A full page exercises sticky headings, scroll behavior, and pagination.
  const scenarios = [
    ["TIMEOUT", "services", "request", "TimeoutError"],
    ["RENDER_FAILED", "work-panel", "render", "TypeError"],
    ["AUTHENTICATION_FAILED", "identity", "refresh-session", "Error"],
    ["NETWORK_FAILED", "tunnel", "connect", "AbortError"],
    ["LOAD_FAILED", "plugins", "install", "Error"],
    ["SERVICE_UNAVAILABLE", "agent-platform", "health-check", "Error"],
    ["UNHANDLED_REJECTION", "agent-webclient", "send-message", "TypeError"],
    ["LAUNCH_FAILED", "startup", "startup", "Error"],
    ["PERMISSION_DENIED", "shell", "open-document", "DOMException"],
    ["UNRESPONSIVE", "browser-use", "navigate", "TimeoutError"],
  ];
  for (let i = 0; i < 20; i++) {
    const [code, module, action, errorType] = scenarios[i % scenarios.length];
    for (let j = 0; j <= (i < 10 ? (i * 3 + 1) % 5 : 0); j++) {
      await send({
        ...sample,
        code,
        module,
        action,
        errorType,
        process: i < 10 ? "main" : "renderer",
        eventId: (100 + i * 10 + j).toString(16).padStart(32, "0"),
        deviceId: ((i + j) % 4).toString(16).padStart(32, "0"),
        occurredAt: Date.now() - (i + 1) * 3900000 - j * 86400000,
        version: "1.2." + (3 - (i % 3)),
        os: i % 3 === 1 ? "win32" : "darwin",
        severity: ["warning", "fatal", "error", "error"][i % 4],
      });
    }
  }
  const headers = { "X-Project-ID": p.id };
  const { items } = await (
    await api.get(url + "/admin/issues", { headers })
  ).json();
  for (const [i, status] of [
    [1, "investigating"],
    [3, "resolved"],
    [5, "resolved"],
    [7, "investigating"],
  ]) {
    const updated = await api.put(url + "/admin/issues/" + items[i].id, {
      headers,
      data: { status },
    });
    assert.ok(updated.ok());
  }
  await button("刷新").click();
  await page.locator("tbody tr").nth(19).waitFor();
  await capture("issues-full");
  await page.setViewportSize({ width: 1280, height: 720 });
  const table = page.locator(".table-wrap");
  const checkTable = async (theme) => {
    const dimensions = await table.evaluate((el) => ({
      height:
        el.clientHeight -
        el.querySelector("thead").getBoundingClientRect().height,
      row: el.querySelector("tbody tr").getBoundingClientRect().height,
      scrollbars: getComputedStyle(el, "::-webkit-scrollbar").width,
      input: document.querySelector(".search input").getBoundingClientRect()
        .height,
      button: document
        .querySelector(".error-filters .more")
        .getBoundingClientRect().height,
    }));
    assert.ok(
      dimensions.height >= 432,
      theme + " data height: " + dimensions.height,
    );
    assert.equal(dimensions.row, 56);
    assert.equal(dimensions.input, 32);
    assert.equal(dimensions.button, 28);
    assert.equal(dimensions.scrollbars, "4px");
    console.log(
      "1280×720 · " + theme + " data area " + dimensions.height + "px",
    );
  };
  await capture("issues-720");
  await table.evaluate((el) => (el.scrollTop = 150));
  await page.locator(".table-wrap[data-scroll-active]").waitFor();
  await page
    .locator(".table-wrap[data-scroll-active]")
    .waitFor({ state: "detached" });
  await button("下一页").click();
  await page
    .locator(".pagination")
    .getByText(/2\s*\/\s*2/)
    .waitFor();
  await button("上一页").click();
  await page.locator("tbody tr").nth(19).waitFor();

  await button("放大趋势图").click();
  await dialog.locator(".recharts-bar").waitFor();
  await capture("trend");
  await button("关闭").click();
  await button("更多筛选").click();
  await page.getByLabel("全部品牌").selectOption("zenmind");
  await button("更多筛选").click();
  await button("移除筛选 · 品牌 · zenmind").click();
  await page.locator("tbody tr").nth(19).waitFor();
  await button("账号设置").click();
  await capture("preferences");
  await page.getByLabel("背景主题").selectOption("paper");
  await button("深色").click();
  await page.reload();
  await button("查看详情").first().waitFor();
  const root = page.locator("html");
  assert.equal(await root.getAttribute("data-theme"), "dark");
  assert.equal(await root.getAttribute("data-background"), "paper");
  for (const material of ["paper", "blueprint", "neutral", "glass"]) {
    for (const mode of ["dark", "light"]) {
      await button("账号设置").click();
      await page.getByLabel("背景主题").selectOption(material);
      await button(mode === "dark" ? "深色" : "浅色").click();
      await button("账号设置").click();
      assert.equal(await root.getAttribute("data-theme"), mode);
      assert.equal(await root.getAttribute("data-background"), material);
      await checkOverflow();
      const image = await page
        .locator("body")
        .evaluate((el) => getComputedStyle(el).backgroundImage);
      assert.equal(image === "none", material === "neutral");
      await checkTable(material + "-" + mode);
      await capture(material + "-" + mode);
    }
  }
  await page.getByLabel("事件编号").fill(sample.eventId);
  await page.waitForFunction(
    () => document.querySelector(".metric strong")?.innerText === "1",
  );
  await button("查看详情").click();
  await dialog.getByText(/main\/index.js:1:238/).waitFor();
  await button("已解决").click();
  await dialog.getByText(/状态变更记录/).waitFor();
  await capture("detail");
  await button("关闭").click();
  await send({ ...sample, eventId: "9".repeat(32), occurredAt: Date.now() });
  await button("重置").click();
  await page
    .getByText("再次发生", { exact: true })
    .and(page.locator(".pill"))
    .waitFor();
  await page.setViewportSize({ width: 1366, height: 860 });
  await capture("preview");
  await page.setViewportSize({ width: 360, height: 815 });
  await checkOverflow();
  await page.waitForFunction(() => {
    const view = document.querySelector(".error-trend .recharts-wrapper");
    return view && view.clientWidth < innerWidth;
  });
  assert.equal(await page.locator(".sidebar").count(), 1);
  assert.equal(
    await table.evaluate((el) => el.scrollWidth > el.clientWidth),
    true,
  );
  assert.ok(
    await button("查看详情")
      .first()
      .evaluate((el) => el.clientWidth >= 44 && el.clientHeight >= 44),
  );
  await capture("mobile");
  await button("更多筛选").click();
  await page.getByLabel("版本", { exact: true }).fill("bad");
  await page
    .getByRole("alert")
    .filter({ hasText: "请输入完整版本号" })
    .waitFor();
  await capture("mobile-filters");
  await checkOverflow();
  await button("重置").click();
  await button("更多筛选").click();
  await button("查看详情").first().click();
  await dialog
    .getByText(/main\/index.js:1:238/)
    .first()
    .waitFor();
  assert.equal(
    await dialog.evaluate((d) => d.scrollWidth > d.clientWidth + 1),
    false,
  );
  await capture("mobile-detail");
  await button("关闭").click();
  await button("展开导航").click();
  await button("历史趋势").click();
  await page.getByRole("table").waitFor();
  await checkOverflow();
  await capture("daily-mobile");
  await button("账号设置").click();
  await button("语言").click();
  await page.keyboard.press("Escape");
  await button("Open navigation").click();
  await button("Projects").click();
  await capture("projects-mobile");
  await button("New project").click();
  await dialog.locator("[name=name]").fill("Example API");
  await dialog.getByRole("combobox").selectOption("service");
  await button("Create project").click();
  await dialog.locator(".secret code").waitFor();
  const token = await dialog.locator(".secret code").innerText();
  assert.ok(token.startsWith("ehs_"));
  await dialog
    .getByRole("button", { name: "Go to issues", exact: true })
    .click();
  await page.getByText("Waiting for the first event").waitFor();
  assert.equal(
    await page
      .locator("body")
      .innerText()
      .then((s) => s.includes(token)),
    false,
  );
  await button("Account settings").click();
  await button("Language").click();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1366, height: 860 });
  await button("项目管理").click();
  await capture("projects");
  await page.getByLabel("搜索项目或环境").fill("example");
  assert.equal(await page.locator("tbody tr").count(), 1);
  await button("暂停接收").click();
  await button("恢复接收").waitFor();
  await button("恢复接收").click();
  await button("暂停接收").waitFor();
  await button("访问权限").click();
  await button("添加只读成员").click();
  await dialog.locator("[name=project]").selectOption(p.id);
  await dialog.locator("[name=username]").fill("reader");
  const readerSecret = randomBytes(4).toString("hex");
  const readerPassword = dialog.locator("[name=password]");
  await readerPassword.fill("一二三四五六😀");
  assert.equal(
    await readerPassword.evaluate((el) => el.checkValidity()),
    false,
  );
  await readerPassword.fill(readerSecret);
  await button("添加只读成员").last().click();
  await button("撤销访问").waitFor();
  await capture("members");
  await page.getByLabel("搜索成员或项目").fill("no-match");
  await page.getByText("没有匹配的结果").waitFor();
  await page.getByLabel("搜索成员或项目").fill("reader");
  await button("撤销访问").waitFor();
  await button("账号设置").click();
  await button("退出登录").click();
  await login("reader", readerSecret);
  await button("查看详情").first().waitFor();
  assert.equal(await button("项目管理").count(), 0);
  await button("查看详情").first().click();
  await dialog
    .getByText(/main\/index.js:1:238/)
    .first()
    .waitFor();
  assert.equal(await button("已解决").count(), 0);
  assert.equal(
    await dialog.getByText(/synthetic-account|Example Test/).count(),
    0,
  );
  await button("关闭").click();
  await button("账号设置").click();
  await button("修改密码").click();
  await dialog.locator("[name=old]").fill(readerSecret);
  const nextSecret = "八" + readerSecret.slice(1);
  await dialog.locator("[name=new]").fill(nextSecret);
  await button("保存").click();
  await login("reader", nextSecret);
  await button("账号设置").click();
  await button("退出登录").click();
  await button("登录").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS · Embedded UI + real API: login, projects, deduplication, history, recurrence, eight theme combinations, pagination, scrolling, mobile details, locale, token, read-only access, password change, logout",
  );
} catch (error) {
  if (page)
    console.error(
      "Current page landmarks:",
      await page.locator("h1,h2,[role=alert]").allTextContents(),
    );
  throw error;
} finally {
  await browser?.close();
  if (server.exitCode === null && server.pid) {
    const stopped = once(server, "exit");
    server.kill("SIGTERM");
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
