# MyLarder 0.1.6 · Windows x64 测试原型

MyLarder 是一款本地运行的家庭食品库存与保质期管理应用，使用 Tauri、React、TypeScript 和 Rust 开发。支持按储存位置浏览、独立追踪未开封库存，以及通过本地 JSON 与智能体交换数据。

![MyLarder 仓库界面](docs/prototype.png)

本仓库包含源码、插画、设计文档和测试。首次从源码运行请看下方「开发」，已有便携包可以直接试用。

## 试用

在 MyLarder 目录运行 MyLarder.exe。若用压缩包，先完整解压。WebView2Loader.dll 必须与程序同目录，系统需有 Microsoft Edge WebView2 Runtime。此版本未签名，未设置系统自启动。

首次启动创建 22 个演示批次，合为 20 张卡。两批鸡蛋共 8 个。吐司故意设置成过期，牛奶和未开封生抽设置成临期。文件会持续保留，时间按首次启动时的本地时间生成。

- 默认只显示食材，打开「调味料」后只显示调味料，可叠加储存位置、搜索和未开封。新增时默认使用当前分类，详情里修改分类会移动整张卡的在用和未开封库存。
- 在卡片区域滚动鼠标滚轮，向下看右侧，向上回左侧。滚轮连续滑动会累积惯性，反向滚动或按下鼠标可中断。关闭系统动画后使用直接滚动。拖动卡片排序。Ctrl+F 搜索。
- 点击三段余量标志调整。双击最左侧一段用完当前批次，5 秒内可撤销。未开封库存使用整条，绿色正常、橙色临期、红色过期。若同时有在用库存，整条在三段下方，点击可查看未开封批次。筛选未开封时，整条与卡片底色同时显示日期状态。计数食品悬停余量条，点加减或输入数字再回车。
- 点击食品查看详情。已有记录点完成或关闭面板时保存，Esc 放弃。多批次时在下方切换批次，显示的总数与剩余数仅指当前批次。直接调整卡片数量则按先到期先消耗的顺序扣减。
- 右上角加号添加。勾选未开封筛选可与储存位置组合。没有对应插画的食品使用占位图标。
- 窗口关闭后驻留托盘，左键图标恢复，右键退出。设置中可切换开机自启动。

## 数据

在齿轮设置中查看并打开当前数据目录。默认目录为 `%LOCALAPPDATA%\com.mylarder.desktop`。选择「更改目录」，选定文件夹后确认迁移。请先暂停外部智能体写入。库存、智能体说明和 backups 全部内容会一并迁移。目标目录若有同名文件或 backups，应用会停止迁移。成功后立即改用新路径，记得同步修改外部智能体的访问路径。默认目录内的 data-directory.json 保存新路径，WebView 缓存与应用偏好留在原处。外接盘断开时请重新连接，应用不会自动重建库存。

inventory.json 为库存，AGENT_GUIDE.md 是给具备本地文件权限的智能体的说明。不会自动连接豆包或上传库存。测试原型不含跨设备同步。

应用约每 400 毫秒检查一次文件，窗口恢复时也会重读。格式错误会暂时停止写入。遇到冲突时请按提示选择。每次备份保留最近 20 份。手工恢复前从托盘退出，另存当前文件，将 backups 里需要的版本复制为 inventory.json，再打开程序。切勿直接覆盖需要保留的数据。

如需正式录入前清空示例，请先从托盘退出并备份库存，仅在确认不再需要原有数据时将 inventory.json 内容改成 `{"schema_version":1,"items":[]}`。不要删除文件。

## 开发

源码位于 src 和 src-tauri。请在配置好 Node 22、npm、Rust 和 Windows 构建工具的 PowerShell 环境中运行。项目本地的 .tools 工具链不随仓库分发。

```powershell
npm ci
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run build
node tests/ui.mjs
npm run tauri -- dev
# 结束开发进程后再构建便携版
npm run tauri -- build --no-bundle
```

UI 测试使用 Edge 临时配置。浏览器预览使用独立的 localStorage，不接触桌面库存。Windows GNU 构建需同时复制 target/release 里的 WebView2Loader.dll。可用 npm run build 后执行 cargo build --manifest-path src-tauri/Cargo.toml --release --features custom-protocol。

[需求与设计](docs/MyLarder.md) · [智能体接口](AGENT_GUIDE.md)
