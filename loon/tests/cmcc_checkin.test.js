const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../scripts/cmcc_checkin.js'), 'utf8');
const sessionSource = () => readFileSync(join(__dirname, '../scripts/cmcc_session.js'), 'utf8');
const renewal = { keepAlive: true, enabled: true, cookie: '' };
const storeKey = 'CMCC_QWHD_COOKIE';
const tokenKey = 'CMCC_QWHD_TOKEN';
const stateKey = 'CMCC_QWHD_SESSION_STATE';
const initialCookie = 'qwhd_center_router=A; QWHD_SESSION_TOKEN=old; yx=test';
const rotated = 'QWHD_SESSION_TOKEN=new; Max-Age=1800; Path=/; HttpOnly';

function simulate(script, { argument, store = { [storeKey]: initialCookie }, request, replies = [] } = {}) {
  const calls = [], notes = [], logs = [];
  let done = 0;
  runInNewContext(script, {
    $argument: argument, $request: request,
    $persistentStore: { read: k => store[k] || '', write: (v, k) => { store[k] = v; return true; } },
    $httpClient: {
      post(options, cb) {
        calls.push(options);
        const respond = replies.shift();
        assert.ok(respond, '未预期的请求 ' + options.url);
        const { error, status = 200, headers = {}, body = { code: 'SUCCESS', success: true } } =
          typeof respond === 'function' ? respond(store) : respond;
        cb(error, { status, headers }, typeof body === 'string' ? body : JSON.stringify(body));
      },
    },
    console: { log: s => logs.push(s) },
    $notification: { post: (_, title, body) => notes.push({ title, body }) },
    $done: () => done++,
  });
  assert.equal(done, 1);
  return { calls, notes, store, logs };
}

test('用户信息接口换发会话时，签到与日历使用新 Cookie', () => {
  const { calls, store } = simulate(source, { replies: [
    { headers: { 'Set-Cookie': [rotated, 'qwhd_center_router=B; Path=/'] } },
    { body: { code: 'TODAY_MARKED', status: 'TODAY_MARKED' } }, { body: calendar() },
  ] });
  assert.equal(calls.length, 3);
  assert.equal(store[tokenKey], 'new');
  for (const req of calls.slice(1)) {
    assert.equal(req.headers.Cookie, store[storeKey]);
    assert.match(req.headers.Cookie, /QWHD_SESSION_TOKEN=new/);
    assert.match(req.headers.Cookie, /qwhd_center_router=B/);
  }
});

test('插件默认关闭续期，独立的定时任务按名称传入开关和 Cookie', () => {
  const plugin = readFileSync(join(__dirname, '../plugins/cmcc_checkin.plugin'), 'utf8');
  assert.match(plugin, /^keepAlive\s*=\s*switch,false,/m);
  const jobs = plugin.split('\n').filter(line => line.startsWith('cron ') && line.includes('/cmcc_session.js'));
  assert.equal(jobs.length, 1);
  assert.match(jobs[0], /^cron "7,27,47 \* \* \* \*"/);
  assert.match(jobs[0], /enable=\{keepAlive\}/);
  const keys = jobs[0].match(/argument=\{([^}]+)\}/)[1].split(',');
  assert.deepEqual(keys.sort(), Object.keys(renewal).sort());
});

test('后台续期只查询一次用户信息，并保存服务器换发的 Cookie', () => {
  const { calls, notes, store, logs } = simulate(sessionSource(), { argument: renewal, replies: [
    { headers: { 'set-cookie': 'qwhd_center_router=B; Expires=Wed, 01 Jan 2031 00:00:00 GMT, ' + rotated } },
  ] });
  assert.deepEqual(calls.map(r => r.url), ['https://wx.10086.cn/qwhdhub/api/mark/user/info']);
  assert.equal(calls[0]['auto-redirect'], false);
  assert.equal(calls[0].body, '{}');
  assert.equal(notes.length, 0);
  assert.equal(store[tokenKey], 'new');
  assert.match(store[storeKey], /QWHD_SESSION_TOKEN=new/);
  assert.match(store[storeKey], /qwhd_center_router=B/);
  assert.doesNotMatch(store[storeKey], /Expires|HttpOnly|Path=|Max-Age/);
  assert.doesNotMatch(logs.join(' '), /QWHD_SESSION_TOKEN|old|new/);
});

test('定时签到关闭、手动 Cookie、空凭据和未知参数均不续期', () => {
  for (const argument of [
    { ...renewal, keepAlive: false }, { ...renewal, enabled: false },
    { ...renewal, cookie: 'QWHD_SESSION_TOKEN=manual' }, { ...renewal, enabled: 'false' },
    { keepAlive: true, enabled: true }, { enabled: true, cookie: '' },
    'keep:{enabled}:{cookie}', 'keep:true:', '', null, undefined,
  ]) {
    assert.equal(simulate(sessionSource(), { argument }).calls.length, 0);
  }
  assert.equal(simulate(sessionSource(), { argument: renewal, store: {} }).calls.length, 0);
});

test('登录失效后暂停后台请求，App 同步新会话后可继续续期', () => {
  for (const reply of [{ body: { code: 'GOTO_LOGIN' } }, { status: 401 },
    { body: { code: 'FAILED', status: 'GOTO_LOGIN' } },
    { status: 302, headers: { location: 'https://wx.10086.cn/qwhdsso/login?actUrl=demo' } },
    { headers: { 'Set-Cookie': 'QWHD_SESSION_TOKEN=; Max-Age=0' } }]) {
    const argument = renewal;
    const { store, notes } = simulate(sessionSource(), { argument, replies: [reply] });
    assert.equal(notes.length, 0);
    assert.equal(store[storeKey], initialCookie);
    assert.equal(simulate(sessionSource(), { argument, store }).calls.length, 0);
    simulate(source, { store, request: { url: 'https://wx.10086.cn/qwhdhub/api/mark/user/info',
      headers: { Cookie: 'QWHD_SESSION_TOKEN=fresh' } } });
    assert.equal(simulate(sessionSource(), { argument, store, replies: [{}] }).calls.length, 1);
  }
});

test('服务器延长原 Cookie 时无需变更令牌，仍记录续期成功时间', () => {
  const before = Date.now();
  const { store } = simulate(sessionSource(), { argument: { ...renewal, cookie: null }, replies: [
    { headers: { 'Set-Cookie': ['QWHD_SESSION_TOKEN=old; Max-Age=1800', 'unrelated=abc'] } },
  ] });
  assert.ok(Number(store[stateKey]) >= before);
  assert.equal(store[tokenKey], 'old');
  assert.doesNotMatch(store[storeKey], /unrelated/);
});

test('手动 Cookie 仅在当前签到调用链内轮换', () => {
  const { calls, store } = simulate(source, { argument: 'QWHD_SESSION_TOKEN=manual', replies: [
    { headers: { 'Set-Cookie': rotated } }, { body: mark }, { body: calendar() },
  ] });
  assert.equal(calls[1].headers.Cookie, 'QWHD_SESSION_TOKEN=new');
  assert.equal(store[storeKey], initialCookie);
});

test('日签查状态期间 App 切换了账号时不继续签到', () => {
  const { calls, store, notes } = simulate(source, { replies: [s => {
    s[storeKey] = 'QWHD_SESSION_TOKEN=another';
    return { headers: { 'Set-Cookie': rotated } };
  }] });
  assert.equal(calls.length, 1);
  assert.match(notes[0].title, /暂停/);
  assert.equal(store[storeKey], 'QWHD_SESSION_TOKEN=another');
});

test('会话失效时日签只换票一次，使用服务端的新会话并恢复续期', () => {
  const store = {
    [storeKey]: initialCookie, [stateKey]: 'paused',
    CMCC_QWHD_APP_AUTH: JSON.stringify({ payload: { token: 'test-app', jwtToken: 'test-jwt' } }),
    CMCC_QWHD_SSO_COOKIE: initialCookie,
  };
  const trace = [];
  const http = (req, cb) => {
    const path = new URL(req.url).pathname.split('/').pop();
    trace.push(path);
    if (path === 'info') return cb(null, { status: 200 }, '{"code":"GOTO_LOGIN"}');
    if (trace.length === 2) {
      assert.doesNotMatch(req.headers.Cookie, /QWHD_SESSION_TOKEN/);
      return cb(null, { status: 302, headers: { Location: 'https://wx.10086.cn/qwhdsso/login' } }, '');
    }
    if (path === 'login') return cb(null, { status: 200 }, 'appTokenLogin?sid=mock');
    if (path === 'appTokenLogin') return cb(null, { status: 200 }, JSON.stringify({
      success: true, data: { url: 'https://wx.10086.cn/qwhdhub/testReturn', jwt: 'test-rotated' },
    }));
    if (path === 'testReturn') return cb(null, { status: 200, headers: { 'Set-Cookie': rotated } }, '');
    assert.match(req.headers.Cookie, /QWHD_SESSION_TOKEN=new/);
    return cb(null, { status: 200 }, JSON.stringify(path === 'domark' ? mark : calendar()));
  };
  let done = 0;
  runInNewContext(source, {
    $persistentStore: { read: k => store[k], write: (v, k) => { store[k] = v; return true; } },
    $httpClient: { get: http, post: http },
    $notification: { post: (_, title) => assert.match(title, /签到成功/) }, $done: () => done++,
  });
  assert.equal(done, 1);
  assert.deepEqual(trace.slice(2), ['login', 'appTokenLogin', 'testReturn', 'domark', 'markstatus']);
  assert.equal(store[stateKey], '');
  assert.equal(store[tokenKey], 'new');
  assert.equal(JSON.parse(store.CMCC_QWHD_APP_AUTH).payload.jwtToken, 'test-rotated');
});

test('限流、暂时断网、无效响应和并发换号均不覆盖会话', () => {
  const headers = { 'Set-Cookie': rotated };
  for (const reply of [{ error: 'offline' }, { status: 429, headers }, { status: 503, headers },
    { body: '<html>busy</html>', headers }, { body: { success: false, code: 'SUCCESS' }, headers },
    { body: { code: 'FAILED' }, headers }, {}]) {
    const { store, notes } = simulate(sessionSource(), { argument: renewal, replies: [reply] });
    assert.equal(store[storeKey], initialCookie);
    assert.equal(notes.length, 0);
    assert.equal(store[stateKey] || '', '');
  }
  const { store } = simulate(sessionSource(), { argument: renewal, replies: [s => {
    s[storeKey] = 'QWHD_SESSION_TOKEN=another';
    return { headers };
  }] });
  assert.equal(store[storeKey], 'QWHD_SESSION_TOKEN=another');
});
const mark = { code: 'SUCCESS', status: 'PRIZE_NO_CONFIG' };
const task = { id: 123456, taskType: 'accumulate', prizeType: '1', lottery: false };
const draw = { id: 654321, taskType: 'accumulate', prizeType: '2', lottery: true, num: '21' };
const prize = { code: 'SUCCESS', data: { prizeName: '流量日包券' } };
const calendar = (...tasks) => ({
  code: 'SUCCESS', success: true,
  data: { userinfo: { accumulateTimes: 20 }, taskAwardChance: tasks },
});

// 按请求顺序提供接口响应，同时核对每次调用的路径与提交内容。
function run(sign, ...steps) {
  const requests = [['/user/info', { code: 'SUCCESS' }], ['/mark31/domark', sign], ...steps];
  const notes = [];
  let done = 0;
  runInNewContext(source, {
    $persistentStore: { read: key => key === 'CMCC_QWHD_COOKIE' ? 'QWHD_SESSION_TOKEN=test' : '' },
    $httpClient: {
      post(options, callback) {
        const [path, result] = requests.shift() || [];
        assert.equal(options.url, 'https://wx.10086.cn/qwhdhub/api/mark' + path);
        if (path !== '/mark31/domark') assert.equal(options.body, '{}');
        if (result instanceof Error) return callback(result);
        callback(null, { status: 200 }, JSON.stringify(result));
      },
    },
    $notification: { post: (_, title, body) => notes.push({ title, body }) },
    $done: () => done++,
  });
  assert.deepEqual(requests.map(([path]) => path), []);
  assert.equal(done, 1);
  assert.equal(notes.length, 1);
  return notes[0];
}

const status = '/mark31/markstatus';
const award = '/mark31/taskAward/123456';
const lottery = '/mark31/taskAward/654321';

test('日签没有直接奖品时仍领取累签奖励，去重并刷新日历', () => {
  const result = run(mark, [status, calendar(task, task)], [award, prize], [status, calendar()]);
  assert.match(result.title, /签到成功/);
  assert.match(result.body, /20 天/);
  assert.match(result.body, /已领取.*流量日包券/);
});

test('当天已签到时可补领，日历无待领任务时不重复提交', () => {
  const signed = { code: 'FAILED', status: 'TODAY_MARKED' };
  const first = run(signed, [status, calendar(task)], [award, prize], [status, calendar()]);
  assert.match(first.title, /已签到/);
  assert.match(first.body, /流量日包券/);
  const next = run({ ...mark, data: { taskAwardChance: [task] } }, [status, calendar()]);
  assert.doesNotMatch(next.body, /已领取/);
});

test('普通奖励和抽奖共用领奖接口，同一任务只提交一次', () => {
  const result = run(mark, [status, calendar(task, draw, { ...draw, id: '654321' })],
    [award, prize], [lottery, { code: 'SUCCESS', status: null, data: { prizeName: '话费券' } }],
    [status, calendar()]);
  assert.match(result.body, /已领取「流量日包券」/);
  assert.match(result.body, /抽奖获得「话费券」/);
});

test('已签到也可以自动抽奖，未中奖和库存不足单独展示', () => {
  for (const [state, message] of [['NOT_WON', /抽奖未中奖/], ['PRIZE_NO_STOCK', /抽奖奖品已抢完/]]) {
    const result = run({ code: 'FAILED', status: 'TODAY_MARKED' },
      [status, calendar({ ...draw, prizeType: 2, lottery: false })],
      [lottery, { code: 'SUCCESS', status: state }], [status, calendar()]);
    assert.match(result.title, /已签到/);
    assert.match(result.body, message);
    assert.doesNotMatch(result.body, /已领取|抽奖获得/);
  }
});

test('抽奖超时或结果不确定时不重复抽取，不显示中奖', () => {
  for (const [response, after] of [
    [new Error('timeout'), calendar(draw)],
    [prize, calendar(draw)],
    [{ ...prize, code: 'FAILED' }, calendar()],
    [{ ...prize, status: 'NET_ERROR' }, calendar()],
  ]) {
    const result = run(mark, [status, calendar(draw)], [lottery, response], [status, after]);
    assert.match(result.body, /抽奖结果未确认/);
    assert.doesNotMatch(result.body, /抽奖获得|已领取/);
  }
});

test('未知类型及无效任务编号均不自动提交', () => {
  const result = run(mark, [status, calendar(
    { ...draw, taskType: 'other' }, { ...draw, id: 0 }, { ...draw, prizeType: '3' },
    { ...task, taskType: 'other' }, { ...task, prizeType: null }, { ...task, id: '../1' }
  )]);
  assert.doesNotMatch(result.body, /已领取|抽奖/);
});

test('普通连签、满签任务按各自编号处理，缺货不计入已领取', () => {
  const result = run(mark, [status, calendar(
    { ...task, taskType: 'continue' }, { ...task, id: '42', taskType: 'fullmark' }
  )], [award, { code: 'SUCCESS', status: 'PRIZE_NO_STOCK' }],
  ['/mark31/taskAward/42', prize], [status, calendar()]);
  assert.match(result.body, /抢完/);
  assert.match(result.body, /已领取.*流量日包券/);
});

test('领取超时不重试，不把签到成功误报成领取成功', () => {
  const result = run(mark, [status, calendar(task)], [award, new Error('timeout')], [status, calendar(task)]);
  assert.match(result.title, /签到成功/);
  assert.match(result.body, /未确认/);
  assert.doesNotMatch(result.body, /已领取/);
});

test('领取响应和日历必须同时确认，失败或仍待领时不报已领取', () => {
  for (const [response, after] of [
    [prize, calendar(task)],
    [prize, new Error('timeout')],
    [{ ...prize, status: 'PRIZE_ISSUE_FAILED' }, calendar()],
    [{ code: 'FAILED', data: prize.data }, calendar()],
    [{ code: 'SUCCESS' }, calendar()],
  ]) {
    const result = run(mark, [status, calendar(task)], [award, response], [status, after]);
    assert.match(result.body, /未确认/);
    assert.doesNotMatch(result.body, /已领取/);
  }
});

test('签到失败或日历失效时不领取，日签直发奖品可单独展示', () => {
  const fail = run({ code: 'FAILED' }, [status, calendar(task)]);
  assert.match(fail.title, /签到失败/);
  const direct = run({ code: 'SUCCESS', data: { markPrize: prize.data } }, [status, { code: 'GOTO_LOGIN' }]);
  assert.match(direct.body, /流量日包券/);
  assert.match(direct.body, /未确认/);
});
