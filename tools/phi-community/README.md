# Phira 社区谱静态同步

从 [Phira 社区曲库](https://phira.moe/chart) 的公开 JSON 列表按 ID 排序、逐页读取。只处理公开且审核通过的条目；一张谱及其原曲是一个条目。同名多谱不会按歌名合并。

从部署仓库根目录运行（Python 3.10+、Node.js、curl 8.4+）：

```sh
python -X utf8 tools/phi-community/sync.py --limit 8 --scan 35 --pages 2 --budget-mib 48
python -X utf8 tools/phi-community/test_sync.py
```

一次最多处理 35 个列表条目、翻 2 页、新增或更新 8 张谱，发布的未切片内容合计不超过 48 MiB；压缩包实际网络传输量可能较大。串行下载，默认相邻谱包间隔 1 秒、单请求 2 MiB/s。可通过 HTTPS_PROXY 设置网络代理。不要让两个同步进程同时写同一个目录。

- 默认输出 `public/games/phigros-web/community/`；默认本机游标 `tools/phi-community/cursor.local.json`（不提交）。下次运行从上次处理位置续传。可用 `--state PATH` 指定同一输出目录专属的游标，`--out PATH` 可生成本地试验目录。首次同步从第 1 页开始。Phira 的结果集持续变化，`--restart` 从头核对，可补回移动过页面的记录；上游更新时间未变的谱不会重下包。遇网络错误保留已完成条目、不跳过出错的位置。过大或不兼容包会明确打印并跳过。该工具是增量镜像，不自动删除既有曲目。
- 仅支持游戏内核已能解析的 PEC、Phigros JSON v3。当前不处理 RPE、特殊资源包和需要包级偏移校准的曲目，也不镜像曲绘、视频和自定义特效。每个包上限 20 MiB，仅读取所选文件，不解压到磁盘；谱面 8 MiB、音乐 16 MiB，设有成员数、膨胀量和压缩比限制。
- `index.json` 引用每片最多 32 条谱的哈希目录页，目录中附谱师、来源页和源包 SHA-256。谱面与音乐均拆成最多 1 MiB 的 SHA-256 命名资源块。相同字节只存一份，index 在批次末写入。将新增页面、资源块和 index 一并发布；不要只复制 index。旧目录页/块有意保留，供之前缓存的 index 使用。
- 批量规模应与 Cloudflare 单次部署的文件数配额和 Git 存储规模匹配。预算是每批输入，不是无限期总配额；大规模全库长期托管宜保留同一目录协议，迁移资源块至自有对象存储。
