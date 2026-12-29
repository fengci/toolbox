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

### 2. 中国移动签到

默认每天 06:00 自动签到，并在通知中显示签到结果和本月累计天数。可在插件设置中调整签到时间。

首次使用时，请在 Loon 中开启脚本和 MitM，登录中国移动 App 并打开签到页。插件会保存签到 Cookie 和 SSO 凭据。签到 Cookie 失效时，插件会尝试自动续期。若提示续期失败，请重新进入 App 签到页更新凭据。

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
