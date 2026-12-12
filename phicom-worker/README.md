# Phira 曲库中转

独立 Worker，只提供公开谱面列表和 ZIP 下载，不使用用户账号。网站先连 Phira，再依次尝试两个专用域名，最后用站内已有的同源接口。安装这个 Worker 不会替换站点 Worker。

在部署仓库根目录操作。确认两个域名都在同一个 Cloudflare 账号下，且没有指向其他服务的现有记录；不要覆盖已有绑定。

```sh
# 本地验证，不发布
node --test tests/phicom.test.mjs tests/phira-api.test.mjs tools/phi-community/live-ui.test.cjs
npx wrangler deploy --dry-run --config phicom-worker/wrangler.example.jsonc

# 管理员发布：部署 phicom，并创建示例配置中的两个 Custom Domains
npx wrangler deploy --config phicom-worker/wrangler.example.jsonc
```

两个域名分别验收，不能用同源成功代替专用域名成功。下面以第一个为例（对第二个域名重复）：列表应返回 200、含 tracks，且允许游戏站点跨域读取；文件应为 200、application/zip，内容能通过 ZIP 完整性检查。

```sh
curl --fail --show-error -i -H "Origin: https://iteamgame.dpdns.org" "https://phicom.iodineteam.org/api/phira/charts?page=1"
curl --fail --show-error -o phira-54187.zip "https://phicom.iodineteam.org/api/phira/charts/54187/file"
python -m zipfile -t phira-54187.zip
```
