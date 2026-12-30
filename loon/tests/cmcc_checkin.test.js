const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../scripts/cmcc_checkin.js'), 'utf8');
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
