# 服务器持久化（0.7.0）

服务器使用 Bun 1.3.14 + SQLite。文档、模板、草稿、有限历史和发布版本都存入共享拓扑库，能访问服务的客户端可以直接读写。浏览器只保留界面偏好、当前图选择和未确认保存的恢复副本。设备参数、运行状态、连接时效和撤销栈不写入数据库。

## 启动与文件结构

```bash
bun install
bun run dev        # Vite 5173 + Bun API 3001，前端同源代理 /api
bun run dev:local  # 原纯浏览器模式，用于离线制作和原交互回归
bun run build     # 工作台、独立组件和服务端
TOPOLOGY_HOST=0.0.0.0 TOPOLOGY_PORT=10001 bun dist-server/index.js
```

服务器模式打开页面即可使用。已有数据库可直接读取，旧版账户文件和会话表会留在原处供旧版本回滚使用。

`bun run dev` 会让 Vite 直连 `127.0.0.1` 上的开发 API，并保留已有代理例外。排查页面的“服务器暂时不可用”时，可以分别请求后端的 `http://127.0.0.1:3001/api/health` 和 Vite 的 `http://127.0.0.1:5173/api/health`。正常情况下，两者都会返回 `status: ok`。端口以终端输出为准。

```text
server/                  HTTP、SQLite 事务及静态资源服务
shared/api.ts            前后端请求、响应及命令类型
src/workspace.ts          前后端复用的文档/草稿/历史/发布规则
src/workspace-client.ts   异步写入、服务器确认快照及重试
src/server-connection.ts 同源请求与连接错误提示
src/server-recovery.ts   本机未同步副本
tests/server/            数据库与 HTTP 验收
tests/server-browser/    真实服务端路径的浏览器验收
dist/                   工作台与展示页静态文件
dist-server/            Bun 服务端构建产物
dist-viewer/            可独立使用的展示 SDK
data/                   本地开发持久数据，不进入构建产物
```

原有纯领域模块仍保留在 `src/`，服务端直接复用校验和命令，避免维护两套规则。没有整体改成 monorepo。独立展示 SDK 不导入服务器或存储客户端，通用文件仍是 v3，Schema 不变。

配置项：

| 环境变量 | 默认值与用途 |
| --- | --- |
| `TOPOLOGY_DATA_DIR` | `./data`；数据库和备份目录 |
| `TOPOLOGY_SITE_DIR` | `./dist`；静态页面目录 |
| `TOPOLOGY_HOST` / `TOPOLOGY_PORT` | `127.0.0.1` / `3001`；监听地址和端口 |
| `TOPOLOGY_ALLOWED_ORIGINS` | 额外允许的写请求 Origin，逗号分隔；默认只接受同源浏览器请求 |
| `TOPOLOGY_RELEASES_DIR` | 部署脚本设置，用于读取保留版本的旧哈希资源 |

工作台、展示页及库 API 都免登录。部署时通过监听地址、防火墙或反向代理限制访问范围。允许访问服务即允许读取整库、修改和删除拓扑，浏览器写请求来源校验仍会执行。

## 保存、冲突与恢复

顶栏标明当前拓扑的位置。从本机打开文件后，浏览器在本地保存草稿；选择“另存到服务器”后创建服务器文档并切换到它。服务器上已有相同 ID 时保留原图，为副本分配新 ID。

自动保存和手动保存均等服务器确认后才显示成功。请求串行发送，在出队时使用最近确认的库版本。等待响应期间继续编辑，旧响应只确认当时的快照，不覆盖新修改。

SQLite 在事务内检查全库版本、执行命令、写入快照并记录请求 ID。两个浏览器基于同一版本写入时，第一个成功，后一个返回 409；不同图同时修改也可能冲突，这是第一版按库保护的边界。切换当前图只改本机偏好，不增加库版本。

断网或服务器异常时，画布保留并显示失败，不会悄悄切回本地库。重试使用相同请求 ID，以便服务器已提交而响应丢失时不重复发布。发生冲突后不能强制覆盖；先导出当前图，再重新读取服务器。在未同步提示的“查看恢复副本”中可将未同步内容恢复为新图、导出或移除。原服务器图保持不变。

页面关闭前同步写入独立本机恢复键，未确认内容触发离开提醒。浏览器禁用存储或配额不足时会提示无法保留本机副本；服务器保存仍可使用。未点击“应用修改”的表单输入不属于文档草稿。

## 导入与备份

点击“打开拓扑 → 整库备份文件 → 导出完整拓扑库”保存当前库；需要导入时，点击“导入完整库备份”选择 JSON 文件。备份包含文档、模板、草稿、历史和发布记录，保留节点和连线 ID、手工坐标/拐点、子图引用及发布关系。普通 `.topology.json` 只包含一张图，不包含历史。

空服务器初始库可被导入的备份替换；已有内容时合并不同 ID 的图。同 ID 的完整内容一致则跳过，不一致则整批拒绝，不自动覆盖或换 ID。导入会导致历史/发布记录超额裁剪时也整批拒绝。完整库导入是校验后的合并；数据库整体还原按下文操作。

当前开发版本已移除浏览器旧存档检测、迁移提示、迁移/原档备份入口和旧存储键自动读取。服务器模式直接读取服务器库；本机恢复副本只用于未确认同步的当前编辑内容。

```bash
bun run backup          # 本地 SQLite 一致性备份
bun run deploy:backup   # 远端一致性备份，返回服务器上的备份路径
```

SQLite 使用 WAL。备份脚本通过 `VACUUM INTO` 生成包含已提交 WAL 数据的一致快照，完成完整性检查后保存数据库和备份元数据。

完整数据库还原需停服务，先另备份现有 `data/`，将备份中的数据库恢复到数据目录，并移走旧数据库对应的 `-wal`、`-shm` 文件，再启动服务。只有完整还原才会替换全库；日常代码回滚不会还原数据库。

## API 与展示接入

拓扑读写接口可直接调用。错误结构为 `{ error: { code, message, ... } }`，请求 JSON 上限为 32 MiB。浏览器写请求校验 Origin。旧版登录、退出和会话路径返回 404。

| 请求 | 行为 |
| --- | --- |
| `GET /api/health` | 进程/数据库可用性，不返回业务内容 |
| `GET /api/workspace` | `{ revision, workspace }`，不缓存 |
| `POST /api/workspace/commands` | `{ expectedRevision, requestId, command }`；成功返回提交后的库和版本 |

命令包括 `saveDraft`、`saveDocument`、`updateLibrary`、`restoreDraft`、`discardDraft`、`publish`、`rollbackPublication`、`importWorkspace`，精确定义见 `shared/api.ts`。完整库导入使用 `importWorkspace`，同 ID 冲突返回 `IMPORT_CONFLICT`。发布还需传 `expectedPublicationRevision`。同一次操作重试沿用请求 ID，新操作使用新 ID。409 表示版本、导入或请求 ID 冲突，422 表示输入不合法。

服务端展示页直接从共享库读取。`?document=ID&draft=1` 读取有效草稿，不带 `draft` 读取手动保存版本。`?published=ID` 每 5 秒检查当前发布，自动草稿不触发展示切换；带 `publication=发布ID` 的固定链接保持该历史快照。断网提示更新失败并保留已加载图，源图删除则当前发布展示清空。

嵌入其他软件时，可将业务后端读取的发布 `document` 传给 `TopologyViewer`，再由宿主使用 `setData` / `updateData` 和链路 API 更新运行值。SDK 和导出的单文件 HTML、PNG、SVG 可独立使用。

## 部署与验证

确认服务的网络访问范围后运行 `bun run deploy`。版本目录只有静态页面和服务代码，持久数据固定在 `/home/ubuntu/station-device-draw/data/`，Bun 运行时在 `runtimes/`。systemd 继续使用 `station-device-draw.service`，端口 10001。部署和回滚共用原数据库。回滚到 0.6.x 的纯静态版本后暂时无法访问服务器库，恢复服务器版本后可继续读取。

```bash
bun run check             # 数据、服务器、部署工具、类型、构建及 SDK 包
bun run test:e2e          # 原本地模式三浏览器回归，专用端口5174
bun run test:e2e:server   # 独立临时数据库，真实服务器路径，端口5183
bun run test:safari:server # macOS实际Safari与Chrome双向存储验收
```

验收覆盖直接打开工作台、保存和跨浏览器读回、发布展示、冲突保护、断网恢复、完整库导入及重启后的数据保留。检查结果见 [迭代工作指引](迭代工作指引.md)。
