# toolbox

个人独立脚本、代理插件与小工具集合。

## 目录结构

```text
toolbox/
└── loon/
    ├── plugins/
    │   ├── FanQieNovel_Clean.lpx   # 番茄小说精简去广告（兼容抖音 / 抖音商城）
    │   ├── cmcc_checkin.plugin     # 中国移动每日签到（支持 SSO 自动换票续期）
    │   └── smzdm_checkin.plugin    # 什么值得买每日签到 + 领奖励
    └── scripts/
        ├── cmcc_checkin.js         # 中国移动签到脚本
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

### 2. 中国移动签到（自动静默换票续期）

自动抓取 `wx.10086.cn/qwhdsso/appTokenLogin` 的 APP 登录凭据，在 30 分钟短效的 `QWHD_SESSION_TOKEN` 失效时自动完成 4 步 SSO 换票续期并完成签到。

Raw 链接：

```text
https://raw.githubusercontent.com/fengci/toolbox/main/loon/plugins/cmcc_checkin.plugin
```

### 3. 什么值得买签到

自动抓取 `user-api.smzdm.com/(share/app|emoji/group)`（纯 GET，避免 gzip POST 丢体）的 Cookie（仅 `sess` 变化时通知），内置零依赖纯 JS MD5 签名，定时后台直连签到并查询当日奖励。

Raw 链接：

```text
https://raw.githubusercontent.com/fengci/toolbox/main/loon/plugins/smzdm_checkin.plugin
```
