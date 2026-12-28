# toolbox

个人独立脚本、代理插件与小工具集合。

## 目录结构

```text
toolbox/
└── loon/
    └── plugins/
        └── FanQieNovel_Clean.lpx   # 番茄小说精简去广告（兼容抖音 / 抖音商城）
```

后续可按类别继续扩展（例如 `loon/rules/`、`surge/`、`clash/`、`userscripts/`、`shell/` 等）。

## Loon 插件

### 番茄小说去广告（精简兼容抖音）

仅屏蔽番茄小说 / 穿山甲广告，移除会误杀抖音商城与字节通用服务的规则（`ecombdapi.com`、`ecombdimg.com`、`zijieapi`、`bytedance.com`、`bytegoofy.com`、`snssdk.com` 精确封禁、`douyin*` 正则及写死 `IP-CIDR`），不解密 `gurd.snssdk.com` / `*.snssdk.com` / `*.byteimg.com`。

Raw 链接：

```text
https://raw.githubusercontent.com/fengci/toolbox/main/loon/plugins/FanQieNovel_Clean.lpx
```
