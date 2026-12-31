# toolbox

个人独立脚本、代理插件与小工具集合。

## 目录结构

```text
toolbox/
└── loon/
    ├── plugins/
    │   ├── FanQieNovel_Clean.lpx   # 番茄小说精简去广告（兼容抖音 / 抖音商城）
    │   ├── cmcc_checkin.plugin     # 中国移动每日签到、领奖与抽奖
    │   └── smzdm_checkin.plugin    # 什么值得买每日签到 + 领奖励
    └── scripts/
        ├── cmcc_checkin.js         # 中国移动签到脚本
        ├── cmcc_session.js         # 中国移动签到会话续期
        └── smzdm_checkin.js        # 什么值得买签到脚本
```

后续可按类别继续扩展（例如 `loon/rules/`、`surge/`、`clash/`、`userscripts/`、`shell/` 等）。

## Loon 插件

### 1. 番茄小说去广告（精简兼容抖音）

仅屏蔽番茄小说 / 穿山甲广告，移除会误杀抖音商城与字节通用服务的规则，不解密 `gurd.snssdk.com` / `*.snssdk.com` / `*.byteimg.com` / `*novelapp.fqnovelvod.com`。

Raw 链接：

```text
https://raw.githubusercontent.com/fengci/toolbox/main/loon/plugins/FanQieNovel_Clean.lpx
```

### 2. 中国移动签到

默认每天 06:00 自动签到，可在插件设置中调整时间。签到成功或当天已签到时，插件会检查签到日历，自动领取连签、累签和满签的普通奖励，并使用这些任务的抽奖机会。通知显示本月签到天数、领取结果和抽奖结果。请在中国移动 App 内自行激活奖品或使用优惠券。

每次运行时，同一任务只提交一次。若通知提示领取或抽奖结果未确认，请在签到页的「我的奖品」核对。再次运行时，插件只处理日历中仍待领取或待抽奖的任务。

首次使用时，请在 Loon 中开启脚本和 MitM，登录中国移动 App 并打开签到页。插件会保存签到 Cookie 和 SSO 凭据。手动填写 Cookie 时，插件优先使用手填值，过期后需手动更新。

如需减少重新打开 App 的次数，请留空手动 Cookie，启用定时签到，再打开插件中的「后台续期」。该开关默认关闭。开启后，Loon 会在每小时的第 7、27、47 分钟查询一次签到登录状态，每天最多 72 次。后台任务只更新服务端下发的签到会话，不会触发签到、领奖或抽奖。保持 Loon 在线，并留意后台请求会延长设备上的登录状态。

如果服务端明确要求重新登录，后台续期会暂停。日签仍会使用已保存的 SSO 凭据尝试换票。长时间断网、Loon 停止运行或服务端撤销授权时，可能需要再次打开 App 签到页。成功换票或同步新的签到 Cookie 后，后台续期恢复。

Raw 链接：

```text
https://raw.githubusercontent.com/fengci/toolbox/main/loon/plugins/cmcc_checkin.plugin
```

### 3. 什么值得买签到

默认每天 06:00 自动签到并查询当日奖励。首次使用时，请打开什么值得买 App 并进入「我的」或签到页。插件会自动保存 Cookie，在登录会话变化时发送通知。

Raw 链接：

```text
https://raw.githubusercontent.com/fengci/toolbox/main/loon/plugins/smzdm_checkin.plugin
```
