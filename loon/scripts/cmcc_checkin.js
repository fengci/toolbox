/**
 * 中国移动每日签到（Loon）
 * https://github.com/fengci/toolbox
 *
 * 在中国移动 App 内打开签到页时，脚本会保存两类凭据。
 * - 签到 Cookie 中的 QWHD_SESSION_TOKEN 用于提交签到和查询本月记录。
 * - App 提供的 token 和签到页保存的 jwtToken 用于通过 SSO 换取新的签到 Cookie。
 *
 * 定时任务优先使用手动填写的 Cookie。留空时使用自动保存的凭据，
 * 在签到 Cookie 缺失或失效时尝试续期。
 * 签到后按日历中的任务编号领取普通奖励并参与抽奖，奖品由用户在 App 内使用。
 */

var NAME = "中国移动签到";
var BASE = "https://wx.10086.cn/qwhdhub/api/mark";
var DEFAULT_ACT_URL =
  "https://wx.10086.cn/qwhdhub/qwhdmark/1021122301?channelId=P00000132551&yx=1391563122";

var STORE_KEY = "CMCC_QWHD_COOKIE";
var TOKEN_KEY = "CMCC_QWHD_TOKEN";
var APP_AUTH_KEY = "CMCC_QWHD_APP_AUTH";
var SSO_COOKIE_KEY = "CMCC_QWHD_SSO_COOKIE";
var SESSION_STATE_KEY = "CMCC_QWHD_SESSION_STATE";
var DEFAULT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview " +
  "leadeon/12.5.9/CMCCIT";

var HTTP_TIMEOUT_MS = 20000;

if (typeof $request !== "undefined" && $request && $request.headers) {
  handleCapture();
} else {
  checkin();
}

function handleCapture() {
  try {
    var url = String($request.url || "");
    if (url.indexOf("/qwhdsso/appTokenLogin") !== -1) {
      captureAppAuth();
    } else if (url.indexOf("/qwhdhub/") !== -1) {
      captureCookie();
    }
  } catch (e) {
    console.log("[" + NAME + "] 未能读取签到会话");
  }
  $done({});
}

function parseLoginResponse(body) {
  var result = safeJson(body);
  if (!result || result.success !== true || !result.data || !result.data.url) return null;
  return {
    url: String(result.data.url),
    jwt: typeof result.data.jwt === "string" ? result.data.jwt : "",
  };
}

function captureAppAuth() {
  var bodyStr = $request.body ? String($request.body) : "";
  var payload = safeJson(bodyStr);
  if (!payload || !payload.token) {
    console.log("[" + NAME + "] appTokenLogin 请求体缺少 APP token，跳过");
    return;
  }

  // 签到页将本次登录返回的 data.jwt 作为下次请求的 jwtToken。
  if (typeof $response !== "undefined" && $response) {
    var login = parseLoginResponse($response.body);
    if (!login) return;
    if (login.jwt) payload.jwtToken = login.jwt;
  }
  if (!payload.jwtToken) return;

  var headers = lowerHeaders($request.headers || {});
  var referer = headers.referer || "";
  var actUrl = extractActUrl(referer) || DEFAULT_ACT_URL;
  var ua = headers["user-agent"] || DEFAULT_UA;
  var ssoCookie = headers.cookie || "";

  var oldRaw = $persistentStore.read(APP_AUTH_KEY) || "";
  var oldAuth = safeJson(oldRaw) || {};
  var changed =
    oldAuth.jwtToken !== payload.jwtToken || oldAuth.token !== payload.token;

  var auth = {
    payload: {
      jwtToken: payload.jwtToken,
      token: payload.token,
      provinceCode: payload.provinceCode || "",
      cityCode: payload.cityCode || "",
      userCheckId: payload.userCheckId || "",
      carrierOperator: payload.carrierOperator || "",
      appVersionCode: payload.appVersionCode || "",
      took: payload.took != null ? payload.took : 27,
    },
    jwtToken: payload.jwtToken,
    token: payload.token,
    actUrl: actUrl,
    ua: ua,
    loginReferer: referer,
    updatedAt: new Date().toISOString(),
  };

  if (!$persistentStore.write(JSON.stringify(auth), APP_AUTH_KEY)) {
    console.log("[" + NAME + "] SSO 凭据保存失败");
    return;
  }
  if (ssoCookie) {
    $persistentStore.write(ssoCookie, SSO_COOKIE_KEY);
  }

  if (changed) {
    $notification.post(NAME, "SSO 凭据已更新", "后续将自动静默换取签到 Cookie");
    console.log("[" + NAME + "] SSO 凭据已更新");
  } else {
    console.log("[" + NAME + "] SSO 凭据静默刷新（未变化）");
  }
}

function captureCookie() {
  var headers = lowerHeaders($request.headers || {});
  var cookie = headers.cookie || "";
  var token = extractToken(cookie);
  if (!token) return;

  var oldCookie = $persistentStore.read(STORE_KEY) || "";
  var oldToken = $persistentStore.read(TOKEN_KEY) || extractToken(oldCookie);

  if (cookie !== oldCookie) {
    $persistentStore.write(cookie, STORE_KEY);
  }
  if (token !== oldToken) {
    $persistentStore.write(token, TOKEN_KEY);
    $persistentStore.write("", SESSION_STATE_KEY);
    console.log("[" + NAME + "] QWHD_SESSION_TOKEN 已刷新");
  }
}

function extractActUrl(referer) {
  if (!referer) return "";
  var m = String(referer).match(/[?&]actUrl=([^&]+)/);
  if (!m) return "";
  try {
    return decodeURIComponent(m[1]);
  } catch (e) {
    return m[1];
  }
}

function extractToken(cookie) {
  if (!cookie) return "";
  var m = String(cookie).match(/(?:^|;\s*)QWHD_SESSION_TOKEN=([^;]+)/);
  if (!m) return "";
  try { return decodeURIComponent(m[1].trim()); } catch (_) { return m[1].trim(); }
}

function readAppAuth() {
  var raw = $persistentStore.read(APP_AUTH_KEY) || "";
  var obj = safeJson(raw);
  if (obj && obj.payload && obj.payload.jwtToken && obj.payload.token) {
    return obj;
  }
  return null;
}

function checkin() {
  var argCookie = resolveArgCookie();
  var storedCookie = $persistentStore.read(STORE_KEY) || "";
  var cookie = argCookie || storedCookie;
  var appAuth = readAppAuth();
  var debug = [];

  if (!cookie || !extractToken(cookie)) {
    if (appAuth && !argCookie) {
      debug.push("no-cookie->sso");
      renewAndRun(appAuth, debug);
      return;
    }
    notifyResult("❌ 缺少凭据", "请打开一次移动 APP 签到页抓取 SSO 凭据");
    return;
  }

  var session = { cookie: cookie, manual: !!argCookie };
  postJson("/user/info", session, {}, appAuth && appAuth.ua, function (err, resp) {
    if (!argCookie && extractToken($persistentStore.read(STORE_KEY)) !== extractToken(session.cookie)) {
      notifyResult("签到已暂停", "查询期间签到会话已变化，请重新运行签到");
      return;
    }
    if (err) {
      debug.push("info:network");
    } else {
      var cls = resp.status === 401 || resp.sessionExpired ? "invalid" : classify(resp.body);
      debug.push("info:" + cls);
      if (cls === "invalid" || cls === "html") {
        if (appAuth && !argCookie) {
          debug.push("expired->sso");
          renewAndRun(appAuth, debug);
          return;
        }
        notifyResult("❌ Cookie 失效", "请重新打开移动 APP 签到页");
        return;
      }
    }

    runMarkFlow(session, appAuth && appAuth.ua, debug);
  });
}

function renewAndRun(appAuth, debug) {
  var original = $persistentStore.read(STORE_KEY) || "";
  renewSession(appAuth, debug, function (err, newCookie, jwt) {
    if (err || !newCookie) {
      notifyResult(
        "❌ 自动续期失败",
        (err || "未获取到新 Cookie") + "，请打开一次移动 APP 签到页"
      );
      return;
    }
    // 只有当前登录会话与发起换票时一致，才能保存新凭据并签到。
    var current = readAppAuth();
    if (
      !current || current.updatedAt !== appAuth.updatedAt ||
      ($persistentStore.read(STORE_KEY) || "") !== original ||
      current.payload.token !== appAuth.payload.token ||
      current.payload.jwtToken !== appAuth.payload.jwtToken
    ) {
      notifyResult("签到已暂停", "换票期间 SSO 凭据已变化，请重新运行签到");
      return;
    }
    if (jwt && jwt !== current.payload.jwtToken) {
      current.jwtToken = jwt;
      current.payload.jwtToken = jwt;
      if (!$persistentStore.write(JSON.stringify(current), APP_AUTH_KEY)) {
        debug.push("JWT 保存失败");
      }
    }
    $persistentStore.write(newCookie, STORE_KEY);
    var newTok = extractToken(newCookie);
    if (newTok) $persistentStore.write(newTok, TOKEN_KEY);
    $persistentStore.write("", SESSION_STATE_KEY);
    debug.push("renew:ok");
    runMarkFlow({ cookie: newCookie, manual: false }, appAuth.ua, debug);
  });
}

function renewSession(appAuth, debug, cb) {
  var ua = appAuth.ua || DEFAULT_UA;
  var actUrl = appAuth.actUrl || DEFAULT_ACT_URL;
  var jar = parseCookieHeader($persistentStore.read(SSO_COOKIE_KEY) || "");
  // 本次换票使用活动页新签发的会话，路由 Cookie 可沿用。
  delete jar.QWHD_SESSION_TOKEN;

  // 访问活动页，读取路由 Cookie 和指向 SSO 登录页的跳转地址。
  httpReq(
    "get",
    {
      url: actUrl,
      headers: {
        "User-Agent": ua,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        Cookie: buildCookieHeader(jar),
      },
      "auto-redirect": false,
    },
    function (err1, res1) {
      if (err1) {
        debug.push("sso1:" + err1);
        cb("活动页请求失败", null);
        return;
      }
      mergeSetCookies(jar, res1.headers);
      var loc = getHeader(res1.headers, "location");
      if (!loc) {
        // 活动页也可以直接下发签到 Cookie。
        if (jar.QWHD_SESSION_TOKEN) {
          cb(null, buildCookieHeader(jar));
          return;
        }
        loc =
          "https://wx.10086.cn/qwhdsso/login?dlwmh=true&actUrl=" +
          encodeURIComponent(actUrl);
      }
      debug.push("sso1:" + res1.status);

      // 登录页的内嵌脚本包含本次换票使用的一次性 sid。
      httpReq(
        "get",
        {
          url: loc,
          headers: {
            "User-Agent": ua,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            Cookie: buildCookieHeader(jar),
          },
          "auto-redirect": false,
        },
        function (err2, res2) {
          if (err2) {
            debug.push("sso2:" + err2);
            cb("SSO 登录页失败", null);
            return;
          }
          mergeSetCookies(jar, res2.headers);
          var sidMatch = String(res2.body || "").match(
            /appTokenLogin\?sid=([A-Za-z0-9_-]+)/
          );
          if (!sidMatch) {
            debug.push("sso2:no-sid");
            cb("未提取到 sid", null);
            return;
          }
          var sid = sidMatch[1];
          debug.push("sso2:sid");

          // 使用 sid 和已保存的登录凭据换取活动页跳转地址及 JWT。
          httpReq(
            "post",
            {
              url: "https://wx.10086.cn/qwhdsso/appTokenLogin?sid=" + encodeURIComponent(sid),
              headers: {
                "User-Agent": ua,
                Accept: "*/*",
                "Content-Type": "application/json;charset=UTF-8",
                Origin: "https://wx.10086.cn",
                Referer: loc,
                Cookie: buildCookieHeader(jar),
              },
              body: JSON.stringify(appAuth.payload),
              "auto-redirect": false,
            },
            function (err3, res3) {
              if (err3) {
                debug.push("sso3:" + err3);
                cb("appTokenLogin 请求失败", null);
                return;
              }
              mergeSetCookies(jar, res3.headers);
              var login = parseLoginResponse(res3.body);
              if (!login) {
                debug.push("sso3:" + classify(res3.body));
                cb("签到页 SSO 换票失败", null);
                return;
              }
              debug.push("sso3:ok");

              // 访问跳转地址，从响应的 Set-Cookie 中读取签到会话。
              httpReq(
                "get",
                {
                  url: login.url,
                  headers: {
                    "User-Agent": ua,
                    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    Referer: loc,
                    Cookie: buildCookieHeader(jar),
                  },
                  "auto-redirect": false,
                },
                function (err4, res4) {
                  if (err4) {
                    debug.push("sso4:" + err4);
                    cb("换取 Cookie 失败", null);
                    return;
                  }
                  mergeSetCookies(jar, res4.headers);
                  if (!jar.QWHD_SESSION_TOKEN) {
                    debug.push("sso4:no-token");
                    cb("响应未包含 QWHD_SESSION_TOKEN", null);
                    return;
                  }
                  debug.push("sso4:ok");
                  cb(null, buildCookieHeader(jar), login.jwt);
                }
              );
            }
          );
        }
      );
    }
  );
}

function runMarkFlow(session, ua, debug) {
  var date = todayYmd();
  var domarkCls = "unknown";
  var rewards = [];

  postJson("/mark31/domark", session, { date: date }, ua, function (err2, resp2) {
    if (err2) {
      domarkCls = "error";
      debug.push("domark:network");
    } else {
      domarkCls = classify(resp2.body);
      debug.push("domark:" + domarkCls);
      var result = safeJson(resp2.body);
      var daily = result && result.data && result.data.markPrize;
      if (domarkCls === "success" && daily && daily.prizeName) {
        rewards.push("日签获得「" + daily.prizeName + "」");
      }
    }

    // 日签直发奖品与连签、累签、满签任务独立结算。再次运行时以日历当前的待领列表为准。
    readCalendar(session, ua, function (calendar) {
      var user = calendar && calendar.userinfo;
      var days = user && user.accumulateTimes != null ? String(user.accumulateTimes) : "";
      function finish() {
        notifyCheckin(domarkCls, days, debug, rewards);
      }
      if (domarkCls !== "success" && domarkCls !== "already") return finish();
      if (!calendar || !Array.isArray(calendar.taskAwardChance)) {
        rewards.push("待领奖励未确认，请查看签到页");
        return finish();
      }
      claimTaskAwards(session, ua, calendar.taskAwardChance, rewards, finish);
    });
  });
}

function readCalendar(session, ua, cb) {
  postJson("/mark31/markstatus", session, {}, ua, function (err, resp) {
    var result = !err && resp.status === 200 && safeJson(resp.body);
    cb(result && result.code === "SUCCESS" && result.success !== false ? result.data : null);
  });
}

function claimTaskAwards(session, ua, tasks, rewards, done) {
  // 签到日历中的普通奖励和抽奖机会使用同一领取接口，任务编号由服务端下发。
  var queue = [];
  tasks.forEach(function (task) {
    if (!task || ["continue", "accumulate", "fullmark"].indexOf(task.taskType) < 0) return;
    var type = String(task.prizeType);
    if (type !== "1" && type !== "2") return;
    var id = String(task.id);
    if (!/^[1-9]\d*$/.test(id) || queue.some(function (item) { return item.id === id; })) return;
    queue.push({ id: id, lottery: type === "2" || task.lottery === true });
  });
  if (!queue.length) return done();

  // 每个任务只提交一次。响应超时也不重发，统一通过最新日历核对领取结果。
  var index = 0;
  function next() {
    if (index < queue.length) {
      var item = queue[index++];
      postJson("/mark31/taskAward/" + item.id, session, {}, ua, function (err, resp) {
        item.result = !err && resp.status === 200 ? safeJson(resp.body) : null;
        next();
      });
      return;
    }
    readCalendar(session, ua, function (calendar) {
      var pending = calendar && calendar.taskAwardChance;
      queue.forEach(function (item) {
        rewards.push(awardMessage(item, pending));
      });
      done();
    });
  }
  next();
}

function awardMessage(item, pending) {
  var result = item.result;
  var status = result && result.status;
  if (status === "PRIZE_NO_STOCK") return item.lottery ? "抽奖奖品已抢完" : "签到奖励已抢完";
  if (status === "NO_MATCHED_PRIZE" || status === "NOT_WON") {
    return item.lottery ? "本次抽奖未中奖" : "本次未获得任务奖励";
  }

  var name = result && result.data && result.data.prizeName;
  var confirmed = name && result.code === "SUCCESS" && result.success !== false &&
    status !== "PRIZE_ISSUE_FAILED" && status !== "PRIZE_NO_CONFIG" && status !== "NET_ERROR";
  if (confirmed && Array.isArray(pending) && !pending.some(function (task) {
    return task && String(task.id) === item.id;
  })) {
    return (item.lottery ? "抽奖获得" : "已领取") + "「" + name + "」";
  }
  return (item.lottery ? "抽奖" : "领取") + "结果未确认，请查看 App 内的「我的奖品」";
}

function notifyCheckin(domarkCls, monthCount, debug, rewards) {
  var days = monthCount || "?";
  var subtitle = "";
  var body = "";

  if (domarkCls === "success") {
    subtitle = "✅ 签到成功";
    body = "本月已签 " + days + " 天";
  } else if (domarkCls === "already") {
    subtitle = "✅ 今日已签到";
    body = "本月已签 " + days + " 天";
  } else if (domarkCls === "invalid" || domarkCls === "html") {
    subtitle = "❌ Cookie 失效";
    body = "请重新打开移动 APP 签到页";
  } else if (domarkCls === "error") {
    subtitle = "❌ 签到失败";
    body = "网络异常，请稍后重试";
  } else {
    subtitle = "❌ 签到失败";
    body = "本月已签 " + days + " 天";
  }

  if (rewards.length) body += "\n" + rewards.join("\n");
  console.log("[" + NAME + "] " + subtitle + " | " + body + " | " + debug.join("; "));
  $notification.post(NAME, subtitle, body);
  $done();
}

function notifyResult(subtitle, body) {
  console.log("[" + NAME + "] " + subtitle + " | " + body);
  $notification.post(NAME, subtitle, body || "");
  $done();
}

function resolveArgCookie() {
  var arg = readArgument();
  if (arg && typeof arg === "object" && arg.cookie) {
    return String(arg.cookie).trim();
  }
  if (typeof arg === "string" && arg) {
    var parsed = parseCookieArgument(arg);
    if (parsed) return parsed;
  }
  return "";
}

function readArgument() {
  if (typeof $argument === "undefined" || $argument === null) return "";
  return $argument;
}

function parseCookieArgument(raw) {
  var text = String(raw).trim();
  if (!text) return "";
  var obj = safeJson(text);
  if (obj && obj.cookie) return String(obj.cookie).trim();
  var m = text.match(/^cookie\s*=\s*([\s\S]+)$/i);
  if (m) return m[1].trim();
  if (text.indexOf("QWHD_SESSION_TOKEN") !== -1) return text;
  return "";
}

function buildHeaders(cookie, ua) {
  return {
    "User-Agent": ua || DEFAULT_UA,
    Accept: "*/*",
    "Content-Type": "application/json;charset=UTF-8",
    Origin: "https://wx.10086.cn",
    Referer: "https://wx.10086.cn/",
    "login-check": "1",
    "x-requested-with": "XMLHttpRequest",
    Cookie: cookie,
  };
}

function lowerHeaders(headers) {
  var out = {};
  Object.keys(headers || {}).forEach(function (k) {
    out[k] = headers[k];
    out[String(k).toLowerCase()] = headers[k];
  });
  return out;
}

function getHeader(headers, name) {
  if (!headers) return "";
  var target = String(name).toLowerCase();
  var keys = Object.keys(headers);
  for (var i = 0; i < keys.length; i++) {
    if (String(keys[i]).toLowerCase() === target) {
      var v = headers[keys[i]];
      if (Array.isArray(v)) return v[0] || "";
      return v == null ? "" : String(v);
    }
  }
  return "";
}

function parseCookieHeader(str) {
  var jar = {};
  if (!str) return jar;
  String(str)
    .split(";")
    .forEach(function (part) {
      var idx = part.indexOf("=");
      if (idx <= 0) return;
      var k = part.slice(0, idx).trim();
      var v = part.slice(idx + 1).trim();
      if (k) jar[k] = v;
    });
  return jar;
}

function mergeSetCookies(jar, headers) {
  if (!headers) return jar;
  var list = [];
  Object.keys(headers).forEach(function (k) {
    if (String(k).toLowerCase() !== "set-cookie") return;
    var val = headers[k];
    if (Array.isArray(val)) {
      val.forEach(function (line) {
        list = list.concat(String(line).split(/,(?=\s*[^;=,\s]+=[^;,]*)/));
      });
    } else if (val != null) {
      // Expires 日期中也含有逗号，只在下一个 Cookie 名称前拆分。
      list = list.concat(String(val).split(/,(?=\s*[^;=,\s]+=[^;,]*)/));
    }
  });
  list.forEach(function (item) {
    var first = String(item).split(";")[0];
    var idx = first.indexOf("=");
    if (idx <= 0) return;
    var k = first.slice(0, idx).trim();
    var v = first.slice(idx + 1).trim();
    var age = String(item).match(/;\s*max-age\s*=\s*(-?\d+)/i);
    var expires = String(item).match(/;\s*expires=([^;]+)/i);
    if (!v || (age ? Number(age[1]) <= 0 : expires && Date.parse(expires[1]) <= Date.now())) {
      delete jar[k];
    } else if (k) {
      jar[k] = v;
    }
  });
  return jar;
}

function buildCookieHeader(jar) {
  return Object.keys(jar || {})
    .filter(function (k) {
      return jar[k] !== "" && jar[k] != null;
    })
    .map(function (k) {
      return k + "=" + jar[k];
    })
    .join("; ");
}

function httpReq(method, opts, cb) {
  var reqOpts = {
    url: opts.url,
    headers: opts.headers || {},
    timeout: HTTP_TIMEOUT_MS,
    node: "DIRECT",
    "auto-redirect": opts["auto-redirect"] !== false,
  };
  if (opts.body != null) reqOpts.body = opts.body;
  var fn = method === "post" ? $httpClient.post : $httpClient.get;
  fn(reqOpts, function (error, response, data) {
    if (error) {
      cb(stringifyErr(error), null);
      return;
    }
    cb(null, {
      status: (response && response.status) || 0,
      headers: (response && response.headers) || {},
      body: data == null ? "" : String(data),
    });
  });
}

// 签到、日历和领奖共享本次会话。手动 Cookie 只在本次运行内更新。
function syncSession(session, resp) {
  if (resp.status !== 200) return;
  var jar = parseCookieHeader(session.cookie);
  var changed = mergeSetCookies({ QWHD_SESSION_TOKEN: jar.QWHD_SESSION_TOKEN }, resp.headers);
  if (!changed.QWHD_SESSION_TOKEN) {
    resp.sessionExpired = true;
    return;
  }
  var result = safeJson(resp.body);
  if (!result || result.success === false || classify(resp.body) !== "success") return;
  jar.QWHD_SESSION_TOKEN = changed.QWHD_SESSION_TOKEN;
  if (changed.qwhd_center_router) jar.qwhd_center_router = changed.qwhd_center_router;
  var next = buildCookieHeader(jar);
  if (!session.manual && $persistentStore.read(STORE_KEY) === session.cookie) {
    if (next !== session.cookie && $persistentStore.write(next, STORE_KEY)) {
      $persistentStore.write(extractToken(next), TOKEN_KEY);
    }
    if ($persistentStore.read(SESSION_STATE_KEY) === "paused") $persistentStore.write("", SESSION_STATE_KEY);
  }
  session.cookie = next;
}

function postJson(path, session, body, ua, cb) {
  httpReq(
    "post",
    {
      url: BASE + path,
      headers: buildHeaders(session.cookie, ua),
      body: JSON.stringify(body || {}),
      "auto-redirect": false,
    },
    function (error, resp) {
      if (!error) {
        if (resp.status >= 300 && resp.status < 400 &&
            /\/qwhdsso\/login(?:\?|$)/i.test(getHeader(resp.headers, "Location"))) resp.sessionExpired = true;
        syncSession(session, resp);
      }
      cb(error, resp);
    }
  );
}

function stringifyErr(err) {
  if (err == null) return "(null)";
  if (typeof err === "string") return err;
  if (err.message) return err.message;
  try {
    return JSON.stringify(err);
  } catch (e) {
    return String(err);
  }
}

function todayYmd() {
  var d = new Date();
  var m = String(d.getMonth() + 1);
  if (m.length < 2) m = "0" + m;
  var day = String(d.getDate());
  if (day.length < 2) day = "0" + day;
  return "" + d.getFullYear() + m + day;
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function classify(body) {
  var text = body || "";
  var lower = text.trim().toLowerCase();
  if (lower.indexOf("<!doctype html") === 0 || lower.indexOf("<html") === 0) return "html";

  var obj = safeJson(text);
  if (obj) {
    var code = String(obj.code || obj.retCode || obj.resultCode || "").toUpperCase();
    var status = String(obj.status || "").toUpperCase();
    var msg = String(obj.msg || obj.message || obj.retMsg || "");
    if (/^(GOTO_LOGIN|NOT_LOGIN|NEED_LOGIN|TOKEN_EXPIRED)$/.test(code) ||
        /^(GOTO_LOGIN|NOT_LOGIN|NEED_LOGIN|TOKEN_EXPIRED)$/.test(status)) return "invalid";
    if (
      status === "HAVE_MARKED" ||
      status === "TODAY_MARKED" ||
      msg.indexOf("已签到") !== -1 ||
      msg.indexOf("今日已签到") !== -1 ||
      msg.indexOf("无法再次签到") !== -1
    ) {
      return "already";
    }
    if (code === "SUCCESS" || code === "0" || code === "0000") return "success";
    var blob = msg + status + code;
    if (
      blob.indexOf("登录") !== -1 ||
      blob.indexOf("失效") !== -1 ||
      blob.indexOf("过期") !== -1 ||
      blob.indexOf("鉴权") !== -1 ||
      blob.indexOf("认证") !== -1 ||
      blob.indexOf("token") !== -1
    ) {
      return "invalid";
    }
    if (code || status || msg) return "failed";
  }
  if (text.indexOf("已签到") !== -1 || text.indexOf("无法再次签到") !== -1) return "already";
  if (text.indexOf("SUCCESS") !== -1 || text.indexOf("签到成功") !== -1) return "success";
  if (text.indexOf("登录") !== -1 || text.indexOf("失效") !== -1 || text.indexOf("过期") !== -1) {
    return "invalid";
  }
  return "unknown";
}
