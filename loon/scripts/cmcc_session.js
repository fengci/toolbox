/**
 * 中国移动签到会话续期（Loon）
 * 仅在使用自动保存的 Cookie 时查询登录状态。此脚本不执行签到、领奖或 SSO 登录。
 */
(function () {
  var cookieKey = "CMCC_QWHD_COOKIE";
  var tokenKey = "CMCC_QWHD_TOKEN";
  var stateKey = "CMCC_QWHD_SESSION_STATE";
  var session = "QWHD_SESSION_TOKEN";
  // Loon 将开关作为布尔值传入，留空的 Cookie 可以是空字符串或 null。
  var arg = typeof $argument === "object" ? $argument : null;
  if (!arg || arg.keepAlive !== true || arg.enabled !== true) return $done();
  if (arg.cookie !== null && (typeof arg.cookie !== "string" || arg.cookie.trim())) return $done();

  var cookie = $persistentStore.read(cookieKey) || "";
  var state = $persistentStore.read(stateKey) || "";
  if (!/(?:^|;\s*)QWHD_SESSION_TOKEN=[^;\s]+/.test(cookie) || state === "paused") return $done();

  var headers = {
    "Content-Type": "application/json;charset=UTF-8",
    "login-check": "1",
    "x-requested-with": "XMLHttpRequest",
    Origin: "https://wx.10086.cn",
    Referer: "https://wx.10086.cn/",
    Cookie: cookie,
  };
  var auth = parseJson($persistentStore.read("CMCC_QWHD_APP_AUTH"));
  if (auth && auth.ua) headers["User-Agent"] = auth.ua;

  $httpClient.post({
    url: "https://wx.10086.cn/qwhdhub/api/mark/user/info",
    node: "DIRECT",
    "auto-redirect": false,
    timeout: 12000,
    headers: headers,
    body: "{}",
  }, function (error, response, data) {
    if (error || !response) return finish("网络异常");
    if ($persistentStore.read(cookieKey) !== cookie) return finish("会话已切换");
    var status = Number(response.status);
    if (status === 401 || (status >= 300 && status < 400 && Object.keys(response.headers || {}).some(function (k) {
      return k.toLowerCase() === "location" && /\/qwhdsso\/login(?:\?|$)/i.test(response.headers[k]);
    }))) return pause();
    if (status !== 200) return finish("HTTP " + status);

    var result = parseJson(data);
    var updated = readCookies(response.headers || {});
    var invalid = /^(GOTO_LOGIN|NOT_LOGIN|NEED_LOGIN|TOKEN_EXPIRED)$/i;
    if (updated.expired || (result && (invalid.test(result.code) || invalid.test(result.status)))) return pause();
    if (!result || result.code !== "SUCCESS" || result.success === false) return finish("登录状态未确认");
    if (!updated[session]) return finish("未下发签到 Cookie");

    var next = cookie.split(";").map(function (part) { return part.trim(); }).filter(function (part) {
      var name = part.split("=")[0];
      return part && name !== session && !(updated.qwhd_center_router && name === "qwhd_center_router");
    });
    next.push(session + "=" + updated[session]);
    if (updated.qwhd_center_router) next.push("qwhd_center_router=" + updated.qwhd_center_router);
    var nextCookie = next.join("; ");
    if (nextCookie !== cookie && !$persistentStore.write(nextCookie, cookieKey)) return finish("会话保存失败");
    var value = updated[session];
    try { value = decodeURIComponent(value); } catch (_) {}
    if ($persistentStore.read(tokenKey) !== value) $persistentStore.write(value, tokenKey);
    $persistentStore.write(String(Date.now()), stateKey);
    finish("已收到签到 Cookie");
  });

  function parseJson(text) {
    try { return JSON.parse(text); } catch (_) { return null; }
  }

  // 仅接收签到会话和路由 Cookie。Expires 日期中的逗号属于日期的一部分。
  function readCookies(fields) {
    var out = {};
    Object.keys(fields).forEach(function (name) {
      if (name.toLowerCase() !== "set-cookie") return;
      String(fields[name]).split(/,(?=\s*[^;,=\s]+=)/).forEach(function (line) {
        var m = line.match(/^\s*(QWHD_SESSION_TOKEN|qwhd_center_router)=([^;]*)/);
        if (!m) return;
        var age = line.match(/;\s*max-age\s*=\s*(-?\d+)/i);
        var expires = line.match(/;\s*expires=([^;]+)/i);
        if (!m[2].trim() || (age ? Number(age[1]) <= 0 : expires && Date.parse(expires[1]) <= Date.now())) {
          if (m[1] === session) out.expired = true;
          return;
        }
        out[m[1]] = m[2].trim();
      });
    });
    return out;
  }

  // 登录明确失效后，由日签任务尝试 SSO 或由 App 同步新会话。
  function pause() {
    $persistentStore.write("paused", stateKey);
    finish("登录已失效，暂停续期");
  }

  function finish(message) {
    console.log("[中国移动签到续期] " + message);
    $done();
  }
})();
