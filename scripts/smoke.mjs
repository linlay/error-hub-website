// The test owns the process, credentials and SQLite files. No real service is contacted.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm, mkdir, access, writeFile } from "node:fs/promises";
import { randomBytes, generateKeyPairSync, sign } from "node:crypto";
import { verifyRollout } from "../../telemetry-server/contracts/v1/verify-rollout.mjs";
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
const rolloutKeys = generateKeyPairSync("ed25519");
const signingKey = path.join(data,"synthetic-signing.pem");
await writeFile(signingKey, rolloutKeys.privateKey.export({ type: "pkcs8", format: "pem" }), {mode:0o600});
const exe = fileURLToPath(new URL("../../telemetry-server/bin/telemetry", import.meta.url));
const fixture = path.join(data, "projects.yml");
const defaults = await readFile(new URL("../../telemetry-server/projects.yml", import.meta.url), "utf8");
await writeFile(fixture, defaults + "\n  - {name: worker, kind: service, environment: production}\n");
const server = spawn(exe, [], {
  env: {
    ...process.env,
    TELEMETRY_SSO_ISSUER: "https://identity.invalid",
    TELEMETRY_SSO_AUDIENCE: "error-hub",
    TELEMETRY_SSO_PUBLIC_KEY: keyFile,
    TELEMETRY_SIGNING_KEY: signingKey,
    ADDR: "127.0.0.1:0",
    DATA_DIR: data,
    PROJECTS_FILE: fixture,
    INITIAL_ADMIN_PASSWORD: secret,
    COOKIE_SECURE: "false",
    TRUSTED_PROXIES: "",
    TELEMETRY_ALLOWED_HOSTS: "",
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
  assert.equal(await page.title(),"Telemetry");
  await capture("login");
  await button("偏好设置").click();
  await button("跟随系统").click();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator('html[data-theme="dark"]').waitFor();
  await page.emulateMedia({ colorScheme: "light" });
  await page.locator('html[data-theme="light"]').waitFor();
  await page.keyboard.press("Escape");
  await login("admin", secret);
  await button("项目管理").click();
  await button("新建项目").waitFor();
  const dialog = page.getByRole("dialog");
  const projectRow = name => page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
  const serviceRow = projectRow("worker");
  await projectRow("platform").getByText("接收中").waitFor();
  await serviceRow.getByText("待领令牌").waitFor();
  await serviceRow.getByRole("button", { name: "领取首次令牌" }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 5);
  await capture("start");
  await button("领取首次令牌").click();
  await dialog.locator(".secret code").waitFor();
  assert.ok((await dialog.locator(".secret code").innerText()).startsWith("ehs_"));
  await button("关闭").click();
  await serviceRow.getByRole("button", { name: "轮换令牌" }).waitFor();
  await serviceRow.getByText("接收中").waitFor();
  assert.equal(await page.locator(".secret").count(), 0);
  await projectRow("desktop")
    .getByRole("button", { name: "接入说明" }).click();
  await dialog.getByText("上报地址", { exact: true }).waitFor();
  const p = (await (await api.get(url + "/admin/projects")).json()).find(
    ({ name }) => name === "desktop",
  );
  assert.equal(p.kind, "client");
  assert.equal(p.id, "desktop");
  await dialog.getByRole("button",{name:"灰度测试"}).click();
  const pinnedKey = Buffer.from(rolloutKeys.publicKey.export({format:"jwk"}).x,"base64url").toString("base64");
  await dialog.getByText(pinnedKey,{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"异常问题"}).click();
  const sample = {
    eventId: "1".repeat(32),
    deviceId: "a".repeat(32),
    occurredAt: Date.now() - 5000,
    version: "1.2.3",
    os: "darwin",
    arch: "arm64",
    module: "updates",
    action: "verify-package",
    code: "UPDATE_CHECKSUM_MISMATCH",
    severity: "error",
    errorType: "Error",
    frames: [{ file: "dist-electron/main/index.js", line: 1, column: 238 }],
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
      scope: "telemetry",
      exp: now + 600,
      iat: now,
    });
  const accessToken =
    content +
    "." +
    sign("sha256", Buffer.from(content), privateKey).toString("base64url");
  const send = async (data, authenticated = false) => {
    const {
      eventId,
      occurredAt,
      version,
      arch,
      os,
      module,
      action,
      code,
      severity,
      errorType,
      frames,
    } = data;
    const r = await fetch(url + "/api/v1/events", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Project-ID": p.id,
        "X-Device-ID": data.deviceId,
        ...(authenticated ? { Authorization: "Bearer " + accessToken } : {}),
      },
      body: JSON.stringify({
        ...(authenticated ? { requireAuth: true } : {}),
        eventId,
        occurredAt,
        version, arch, os,
        deploymentMode:"desktop_bundled",process:"main",buildId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        error: { module, action, code, severity, type: errorType, frames },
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
  await dialog.getByRole("button", { name: "查看异常", exact: true }).click();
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
  await page.getByLabel("全部部署形态",{exact:true}).selectOption("desktop_bundled");
  await page.waitForFunction(()=>document.querySelector(".metric strong")?.innerText==="14");
  await button("重置").click();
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
        action: i < 10 ? action : "unknown",
        errorType,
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
  assert.equal(await page.getByLabel("全部品牌").count(), 0);
  await page.getByLabel("全部模块").selectOption("updates");
  await button("更多筛选").click();
  await button("移除筛选 · 模块 · updates").click();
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
  await page.getByLabel("搜索项目或环境").fill("example api");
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
  // Synthetic telemetry exercises the real collector, not the admin cookie.
  const fixtureJSON = async (name) =>
    JSON.parse(await readFile(new URL("../../telemetry-server/contracts/v1/" + name + ".json", import.meta.url),"utf8"));
  const profile = await fixtureJSON("profile");
  const feedback = await fixtureJSON("feedback");
  feedback.context.eventIds = [sample.eventId];
  for (const [name, body, want] of [["profile",profile,204],["feedback",feedback,201]]) {
    const res = await fetch(url + "/api/v1/" + name,{
      method:"POST",headers:{"Content-Type":"application/json",...headers,
      "X-Device-ID":sample.deviceId},body:JSON.stringify(body)
    });
    assert.equal(res.status,want);
  }
  const usage = await fixtureJSON("usage");
  const installation = {"Content-Type":"application/json", ...headers, "X-Device-ID":sample.deviceId};
  for(const day of [7,6,5,4,3,2,1,1]) {
    for(let i=0;i<=8-day;i++) {
      const res = await fetch(url+"/api/v1/usage",{
        method:"POST",headers:{...installation,"X-Device-ID":i.toString(16).padStart(32,"a")},
        body:JSON.stringify({...usage,version:i%2?"0.6.1":"0.6.0",
          day:new Date(Date.now()-day*86400000).toISOString().slice(0,10)})
      });
      assert.equal(res.status,204);
    }
  }
  await button("概览").click();
  await page.getByLabel("当前项目").selectOption(p.id);
  await page.getByText("0.6.0",{exact:true}).first().waitFor();
  await checkOverflow();
  await capture("overview");
  await button("版本与环境").click();
  await page.getByText("macOS 15.3.1",{exact:true}).waitFor();
  await capture("environments");
  await button("工具链").click();
  await page.getByText("maven",{exact:true}).waitFor();
  await checkOverflow();
  await capture("toolchains");
  await button("每日版本分布").click();
  await page.getByText("0.6.0 × 1",{exact:true}).waitFor();
  await button("使用洞察").click();
  await page.getByText("工作台",{exact:true}).waitFor();
  assert.equal(await page.locator(".usage-metrics strong").first().innerText(),"35");
  await page.getByLabel("版本",{exact:true}).selectOption("0.6.0");
  await button("工具调用").click();
  await page.getByText("Shell",{exact:true}).waitFor();
  await checkOverflow();
  await capture("usage");
  await button("升级漏斗").click();
  await page.getByText("下载",{exact:true}).waitFor();
  await button("灰度测试").click();
  await button("新建开关").click();
  await dialog.locator('input[name="name"]').fill("new-work-panel");
  await dialog.locator('input[name="description"]').fill("新版工作台");
  await dialog.locator('input[name="percent0"]').fill("100");
  await dialog.locator('select[name="targetChannel0"]').selectOption("beta");
  await button("保存草稿").click();
  await page.getByText("new-work-panel",{exact:true}).waitFor();
  await button("版本通道").click();
  await button("新建通道").click();
  await dialog.locator('select[name="name"]').selectOption("beta");
  await dialog.locator('input[name="version"]').fill("0.6.1-beta.1");
  await dialog.locator('input[name="url0"]').fill("https://downloads.example.test/new.dmg");
  await dialog.locator('input[name="sha0"]').fill("a".repeat(64));
  await dialog.locator('input[name="percent0"]').fill("100");
  await button("保存草稿").click();
  await page.getByText("0.6.1-beta.1",{exact:true}).waitFor();
  await button("模拟命中").click();
  await button("开始模拟").click();
  await dialog.getByText("命中",{exact:true}).waitFor();
  await dialog.getByText("推荐版本 · 0.6.1-beta.1").waitFor();
  await capture("simulation");
  await button("关闭").click();
  const publishDraft = async (v) => {
    await button("发布草稿").click();
    await button("确认发布").click();
    await page.getByText("线上快照 v"+v,{exact:true}).waitFor();
  };
  const pull = async (v,enabled) => {
    const body=JSON.stringify({...await fixtureJSON("rollout"),nonce:randomBytes(16).toString("hex")});
    const res=await fetch(url+"/api/v1/rollout",{method:"POST",headers:installation,body});
    assert.equal(res.status,200);
    const envelope=await res.json();
    const ctx={installationId:sample.deviceId,publicKey:pinnedKey,projectId:p.id,body,lastVersion:v};
    const decision=verifyRollout({...envelope,flags:{}},ctx);
    assert.throws(()=>verifyRollout({...envelope,signature:"bad"},ctx));
    assert.throws(()=>verifyRollout(envelope,{...ctx,body:body+" "}));
    assert.throws(()=>verifyRollout(envelope,{...ctx,now:decision.expiresAt}));
    assert.throws(()=>verifyRollout(envelope,{...ctx,lastVersion:v+1}));
    assert.equal(decision.snapshotVersion,v);
    assert.equal(decision.flags["new-work-panel"],enabled);
    assert.equal(decision.release.version,"0.6.1-beta.1");
  };
  await publishDraft(1);
  await pull(1,true);
  await checkOverflow();
  await capture("rollout");
  await button("功能开关").click();
  await button("编辑").click();
  await dialog.locator('[name="enabled"]').uncheck();
  await button("保存草稿").click();
  await dialog.waitFor({state:"hidden"});
  await publishDraft(2);
  await pull(2,false);
  await button("回滚").click();
  await button("确认回滚").click();
  await page.getByText("线上快照 v3",{exact:true}).waitFor();
  await pull(3,true);
  await button("发布记录").click();
  await page.getByText(/回滚快照 v1/).waitFor();
  await button("意见反馈").click();
  await button("查看详情").click();
  await dialog.getByText("内存 (GB) · 16",{exact:true}).waitFor();
  await dialog.getByLabel("反馈状态").selectOption("planned");
  await button("保存").click();
  await dialog.locator(".feedback-change").waitFor();
  await capture("feedback");
  await dialog.getByRole("button",{name:sample.eventId}).click();
  await page.waitForFunction(()=>document.querySelector(".metric strong")?.innerText==="1");
  assert.equal(await page.getByLabel("事件编号").inputValue(),sample.eventId);
  await button("审计日志").click();
  await page.getByText("更新反馈状态",{exact:true}).waitFor();
  assert.ok(!(await page.locator("body").innerText()).includes(token));
  await capture("audit");
  // P0 Devices inventory + P1 Version quality + P1 Org/SSO binding + P2 Department heatmap
  const winDeviceId = "b".repeat(32);
  {
    const res = await fetch(url + "/api/v1/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers, "X-Device-ID": winDeviceId },
      body: JSON.stringify({
        deploymentMode: "desktop_bundled", channel: "stable", version: "0.6.2",
        components: { desktop: "0.6.2" }, os: "win32", osVersion: "10.0.26100", arch: "x64",
        hardware: { manufacturer: "Dell", model: "XPS 15", memoryGB: 32 },
      }),
    });
    assert.equal(res.status, 204);
  }
  await button("设备清单").click();
  await page.getByText("10.0.26100", { exact: true }).first().waitFor();
  await page.getByLabel("操作系统").selectOption("win32");
  await page.getByLabel("系统版本").fill("10.0.26");
  await page.getByLabel("Desktop 版本").fill("0.6.2");
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);
  await button("查看详情").first().click();
  await dialog.getByText("Dell", { exact: false }).waitFor();
  await button("关闭").click();
  await button("重置").click();
  await checkOverflow();
  await button("版本质量").click();
  await page.getByText("100.0%", { exact: true }).first().waitFor();
  assert.equal((await page.locator("body").innerText()).includes("设备异常率"), true); // methodology disclaimer text
  await checkOverflow();
  // Bind sample device with SSO token and send org usage for yesterday.
  {
    const bindRes = await fetch(url + "/api/v1/org/binding", {
      method: "POST",
      headers: {
        "Content-Type": "application/json", ...headers,
        "X-Device-ID": sample.deviceId,
        Authorization: "Bearer " + accessToken,
      },
      body: JSON.stringify({ consent: true }),
    });
    assert.equal(bindRes.status, 200);
  }
  await button("组织与用户").click();
  await button("导入 CSV").click();
  await dialog.getByLabel("部门 CSV", { exact: true }).fill("department_id,parent_id,name\nD10,,研发中心\nD11,D10,客户端组\n");
  await dialog.getByLabel("用户 CSV", { exact: true }).fill("user_id,name,department_id,sso_subject,status\nU01,Example Test,D11,synthetic-account,active\n");
  await button("预览校验").click();
  await dialog.getByText("校验通过，可确认导入").waitFor();
  await button("确认导入").click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("Example Test", { exact: true }).first().waitFor();
  await checkOverflow();
  {
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const orgUsageRes = await fetch(url + "/api/v1/org/usage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json", ...headers,
        "X-Device-ID": sample.deviceId,
        Authorization: "Bearer " + accessToken,
      },
      body: JSON.stringify({
        batchId: "f".repeat(32),
        day: yesterday,
        deploymentMode: "desktop_bundled",
        version: "0.6.0",
        desktopVersion: "0.6.0",
        os: "darwin",
        osVersion: "15.3.1",
        arch: "arm64",
        supportedFeatures: ["work-panel", "kanban"],
        features: { "work-panel": 5, kanban: 0 },
      }),
    });
    assert.equal(orgUsageRes.status, 204);
  }
  await button("使用洞察").click();
  await button("部门使用").click();
  await page.locator(".heatmap-table").getByText("客户端组", { exact: true }).waitFor();
  await page.locator(".heatmap-table button.hm-sq").first().click();
  await page.locator(".hm-cal").waitFor();
  await page.locator(".hm-cal button.hm-sq").last().click();
  await checkOverflow();
  await page.setViewportSize({width:360,height:815});
  await checkOverflow();
  for (const tab of ["概览","设备清单","版本质量","使用洞察","灰度测试","意见反馈","版本与环境","组织与用户"]) {
    await button("展开导航").click();
    await button(tab).click();
    await page.locator(".workspace .panel").first().waitFor();
    if(tab==="使用洞察"||tab==="灰度测试") await capture(tab==="使用洞察"?"usage-mobile":"rollout-mobile");
    await checkOverflow();
  }
  await button("展开导航").click();
  await button("版本与环境").click();
  await page.locator(".workspace .panel").first().waitFor();
  await button("工具链").click();
  await page.getByText("maven",{exact:true}).waitFor();
  await checkOverflow();
  await capture("toolchains-mobile");
  await page.setViewportSize({width:1366,height:860});
  await button("账号设置").click();
  await button("退出登录").click();
  await login("reader", readerSecret);
  await button("查看详情").first().waitFor();
  assert.equal(await button("项目管理").count(), 0);
  assert.equal(await button("组织与用户").count(), 0);
  assert.equal(await button("灰度测试").count(), 0);
  assert.equal(await button("意见反馈").count(), 0);
  assert.equal(await button("审计日志").count(), 0);
  await button("设备清单").click();
  await page.getByText("10.0.26100", { exact: true }).first().waitFor();
  assert.equal(await page.getByLabel("项目范围").count(), 0);
  assert.equal(await page.getByText(/Example Test|Dell/).count(), 0);
  await button("使用洞察").click();
  await page.getByText("工作台", { exact: true }).waitFor();
  assert.equal(await button("部门使用").count(), 0);
  await button("异常问题").click();
  await button("查看详情").first().waitFor();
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
    "PASS · Embedded UI + real API: login, projects, profile, feedback, daily usage, signed rollout, simulation, rollback, audit, deduplication, history, recurrence, eight theme combinations, pagination, scrolling, mobile details, locale, token, read-only access, password change, logout",
  );
} catch (error) {
  if (page)
    console.error(
      "Current page landmarks:",
      await page.locator("h1,h2,[role=alert]").allTextContents().catch(() => []),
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
